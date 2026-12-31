"use strict";

const express = require("express");
const disposition = require("content-disposition");
const {randomBytes} = require("crypto");
const fs = require("fs-extra");
const path = require("path");
const execFile = require("util").promisify(require("child_process").execFile);

const pageSize = 100;
const chunkSize = 8 * 1024 * 1024;
const token = () => randomBytes(16).toString("hex");

// A small JSON file is the commit record for each message. Only IDs and
// the newest page stay in memory. Attachments and profile photos are separate.
class MessageHistory {
    constructor(root) {
        this.root = root;
        this.dir = path.join(root, "current");
        this.files = new Map();
        this.uploads = new Map();
        this.recent = new Map();
        this.ids = [];
        this.lastId = 0;
        fs.mkdirSync(this.dir, {recursive: true, mode: 0o700});
        for (const name of fs.readdirSync(root)) {
            if (/^cleared-[a-f0-9]{32}$/.test(name)) this.discard(path.join(root, name));
        }
        const names = fs.readdirSync(this.dir);
        for (const name of names) {
            const match = /^(\d+)(?:-([a-f0-9]{32}))?\.json$/.exec(name);
            if (!match || !Number.isSafeInteger(Number(match[1]))) continue;
            const id = Number(match[1]);
            this.ids.push(id);
            if (match[2]) this.files.set(match[2], id);
        }
        // An interrupted upload or a crash between the two renames leaves no
        // committed message. Never expose that file, even if its ID is known.
        for (const name of names) {
            if (/^[a-f0-9]{32}\.part$|^\d+\.tmp$/.test(name) ||
                (/^[a-f0-9]{32}\.bin$/.test(name) && !this.files.has(name.slice(0, 32)))) {
                fs.unlinkSync(path.join(this.dir, name));
            }
        }
        this.ids.sort((a, b) => a - b);
        this.lastId = this.ids[this.ids.length - 1] || 0;
        this.fileByMessage = new Map(Array.from(this.files, ([file, id]) => [id, file]));
    }

    filename(id, file) {
        return path.join(this.dir, id + (file ? "-" + file : "") + ".json");
    }

    read(id) {
        if (this.recent.has(id)) return this.recent.get(id);
        const entry = fs.readJsonSync(this.filename(id, this.fileByMessage.get(id)));
        if (this.ids.length <= pageSize || id >= this.ids[this.ids.length - pageSize]) this.recent.set(id, entry);
        return entry;
    }

    page(query) {
        const end = query.before === undefined ? this.ids.length : this.ids.indexOf(Number(query.before));
        if (end < 0) return {messages: [], hasEarlier: false};
        if (query.before === undefined && Number(query.latest) === (this.ids[end - 1] || 0)) return {messages: null};
        const start = Math.max(0, end - pageSize);
        return {messages: this.ids.slice(start, end).map(id => this.read(id)), hasEarlier: start > 0};
    }

    append(entry, photo, file) {
        const id = Math.max(Date.now(), this.lastId + 1);
        const tmp = path.join(this.dir, id + ".tmp");
        if (photo) {
            const icon = path.join(this.dir, entry.user.icon.slice("/message-icon/".length) + ".jpg");
            if (!fs.existsSync(icon)) fs.writeFileSync(icon, photo, {mode: 0o600, flag: "wx"});
        }
        entry.id = id;
        if (file) entry.file = file;
        try {
            fs.writeFileSync(tmp, JSON.stringify(entry), {mode: 0o600, flag: "wx"});
            if (file) fs.renameSync(this.partial(file.id), this.binary(file.id));
            fs.renameSync(tmp, this.filename(id, file && file.id));
        } catch (error) {
            fs.unlink(tmp).catch(() => {});
            if (file) fs.unlink(this.binary(file.id)).catch(() => {});
            throw error;
        }
        this.lastId = id;
        this.ids.push(id);
        this.recent.set(id, entry);
        if (this.ids.length > pageSize) this.recent.delete(this.ids[this.ids.length - pageSize - 1]);
        if (file) {
            this.files.set(file.id, id);
            this.fileByMessage.set(id, file.id);
        }
    }

    partial(id) { return path.join(this.dir, id + ".part"); }
    binary(id) { return path.join(this.dir, id + ".bin"); }

    async availableBytes() {
        // This station still supports Node 12, before fs.statfs was available.
        // df reports space available to normal users, excluding reserved blocks.
        const {stdout} = await execFile("df", ["-B1", "--output=avail", this.dir], {timeout: 3000});
        let bytes = Number(stdout.trim().split(/\s+/).pop());
        for (const {file, offset} of this.uploads.values()) bytes -= file.size - offset;
        return bytes;
    }

    icon(key, res) {
        if (!/^[a-f0-9]{40}$/.test(key)) return res.sendStatus(404);
        res.set("Cache-Control", "private, no-store").sendFile(path.join(this.dir, key + ".jpg"), {cacheControl: false},
            err => { if (err && !res.headersSent) res.sendStatus(404); });
    }

    cancel(id) {
        const pending = this.uploads.get(id);
        if (!pending) return;
        clearTimeout(pending.timer);
        this.uploads.delete(id);
        fs.unlink(this.partial(id)).catch(() => {});
    }

    async discard(dir) {
        try { await fs.remove(dir); }
        catch (error) { console.warn("Could not remove cleared chat files", error.code); }
    }

    clear() {
        // Switch histories atomically. New messages and uploads can proceed
        // while the old directory is being removed, even after a crash.
        const old = path.join(this.root, "cleared-" + token());
        fs.renameSync(this.dir, old);
        try { fs.mkdirSync(this.dir, {mode: 0o700}); }
        catch (error) { fs.renameSync(old, this.dir); throw error; }
        for (const pending of this.uploads.values()) clearTimeout(pending.timer);
        this.uploads.clear();
        this.ids.length = 0;
        this.recent.clear();
        this.files.clear();
        this.fileByMessage.clear();
        return this.discard(old);
    }

    router(publish) {
        const router = express.Router();
        router.use((req, res, next) => {
            if (!req.socket || typeof req.pipe !== "function") return res.status(400).end();
            res.set("Cache-Control", "private, no-store");
            if (req.method === "OPTIONS" || (!["GET", "HEAD"].includes(req.method) &&
                req.get("X-GuyStation-Upload") !== "message")) return res.sendStatus(403);
            next();
        });

        // Keep each HTTP request small enough for the public reverse proxy.
        // The browser sends one chunk at a time and the server checks its offset.
        router.post("/", express.json({limit: "128kb"}), async (req, res) => {
            const body = req.body || {};
            if (!Number.isSafeInteger(body.size) || body.size < 0 || typeof body.filename !== "string" ||
                typeof body.userId !== "string" || !body.userId || typeof body.content !== "string") return res.sendStatus(400);
            const available = await this.availableBytes().catch(() => NaN);
            if (body.size > available) return res.status(507).json({message: "There isn’t enough free space on this GuyStation for that file."});
            if (this.uploads.size >= 8) return res.status(429).json({message: "Several files are uploading. Try again shortly."});
            const name = body.filename.replace(/[\x00-\x1f\x7f-\x9f/\\\u202a-\u202e\u2066-\u2069]/g, "_").trim();
            const id = token();
            const file = {id, name: name && !/^\.+$/.test(name) && Buffer.byteLength(name) <= 255 ? name : "attachment", size: body.size};
            const timer = setTimeout(() => this.cancel(id), 10 * 60 * 1000).unref();
            this.uploads.set(id, {body, file, timer, offset: 0, busy: false});
            res.status(201).json({id});
        });

        router.delete("/:id", (req, res) => {
            this.cancel(req.params.id);
            res.sendStatus(204);
        });

        router.post("/:id", (req, res, next) => {
            const pending = this.uploads.get(req.params.id);
            if (!pending) return res.status(410).json({message: "This upload expired or chat was cleared."});
            if (pending.busy || String(pending.offset) !== req.query.offset) return res.sendStatus(409);
            pending.busy = true;
            pending.timer.refresh();
            res.locals.uploadId = req.params.id;
            req.once("aborted", () => this.cancel(res.locals.uploadId));
            next();
        }, express.raw({type: "application/octet-stream", limit: chunkSize}), async (req, res) => {
            const id = req.params.id;
            const pending = this.uploads.get(id);
            if (!pending) return res.sendStatus(410);
            const {file, body, offset} = pending;
            const data = req.body;
            if (!Buffer.isBuffer(data) || data.length > file.size - offset || (!data.length && file.size)) {
                this.cancel(id);
                return res.sendStatus(400);
            }
            try {
                await fs.appendFile(this.partial(id), data, {flag: offset ? "a" : "wx", mode: 0o600});
                if (!this.uploads.has(id)) {
                    await fs.unlink(this.partial(id)).catch(() => {});
                    return res.sendStatus(410);
                }
                pending.offset += data.length;
                pending.timer.refresh();
                if (pending.offset < file.size) {
                    pending.busy = false;
                    return res.json({ok: true});
                }
                // Publish checks the active player and commits synchronously
                // after its last await. A clear during validation invalidates it.
                const problem = await publish(body, file, () => this.uploads.has(id));
                this.cancel(id);
                if (problem) return res.status(422).json({message: problem});
                res.status(201).json({ok: true});
            } catch (error) {
                this.cancel(id);
                res.status(507).json({message: "Couldn’t save the attachment. Check the station’s free space and player."});
            }
        });
        router.use((error, req, res, next) => {
            if (res.locals.uploadId) this.cancel(res.locals.uploadId);
            res.status(error.status === 413 ? 413 : 400).json({message: "Couldn’t receive this upload."});
        });
        router.get("/:id", (req, res) => {
            const id = req.params.id;
            if (!this.files.has(id)) return res.sendStatus(404);
            const {file} = this.read(this.files.get(id));
            res.set({
                "Content-Type": "application/octet-stream",
                "Content-Disposition": disposition(file.name),
                "X-Content-Type-Options": "nosniff",
                "Content-Security-Policy": "sandbox",
                "Cross-Origin-Resource-Policy": "same-origin"
            });
            res.sendFile(this.binary(id), {cacheControl: false}, err => {
                if (err && !res.headersSent) res.sendStatus(404);
            });
        });
        return router;
    }
}

module.exports = MessageHistory;
