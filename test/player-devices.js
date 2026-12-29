"use strict";

const assert = require("assert");
const fs = require("fs-extra");
const os = require("os");
const path = require("path");
const Players = require("../src/lib/players");

async function run() {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "gs-player-devices-"));
    try {
        const file = path.join(root, "players.json");
        const phone = "0123456789abcdef".repeat(2), tablet = "b".repeat(32), other = "c".repeat(32);
        const original = {id: "default", name: "Default", blocked: []};
        await fs.writeJson(file, {active: original.id, profiles: [original]});
        const players = new Players(file);
        await players.load();
        players.catalog({nes: {}, browser: {}});
        assert.strictEqual(players.forDevice(phone), players.current);
        assert.strictEqual(players.list(phone).independent, false);

        // Explicitly choosing the TV's current player must survive the next TV switch.
        const useDefault = {action: "switch", id: "default"};
        await players.change(useDefault, phone);
        assert.strictEqual(players.list(phone).independent, true);
        await players.change({action: "create", name: "TV", blocked: []});
        const tv = players.current;
        assert.strictEqual(players.forDevice(phone).id, "default");
        assert.strictEqual(players.list(phone).tv, tv.id);
        assert.strictEqual(players.forDevice(other), tv);
        for (const malformed of [null, "", "a".repeat(31), "a".repeat(33), phone.toUpperCase(), [phone], "__proto__"]) {
            assert.strictEqual(players.forDevice(malformed), tv);
            assert.strictEqual(players.list(malformed).independent, false);
            await assert.rejects(players.change(useDefault, malformed), /Invalid player device/);
        }
        await assert.rejects(players.change({action: "follow"}), /device/);
        assert.strictEqual(players.current, tv);

        const pin = "2718";
        await players.change({action: "pin", newPin: pin});
        const create = {action: "create", name: "Guest", blocked: ["browser"], icon: "cheetah"};
        await assert.rejects(players.change(create, tablet), /PIN/);
        await players.change({...create, pin}, tablet);
        const guest = players.forDevice(tablet);
        assert.strictEqual(players.current, tv);
        assert.strictEqual(guest.name, "Guest");
        assert.strictEqual(players.list(tablet).active, guest.id);
        assert.strictEqual(players.list(tablet).hasPin, true);
        const exposed = JSON.stringify(players.list(tablet));
        for (const secret of [phone, tablet, "devices", "digest", "salt", '"pin"']) assert(!exposed.includes(secret));

        // A device must unlock its own restricted player to leave it, even when the TV is unrestricted.
        await assert.rejects(players.change(useDefault, tablet), /PIN/);
        await assert.rejects(players.change({action: "follow", pin: "0000"}, tablet), /PIN/);
        await players.change({action: "edit", id: guest.id, name: "Kids", blocked: guest.blocked, pin}, tablet);
        assert.strictEqual(players.forDevice(tablet).icon, "cheetah");
        assert.strictEqual(players.forDevice(tablet).name, "Kids");
        assert.strictEqual(players.current, tv);

        const rebooted = new Players(file);
        await rebooted.load();
        assert.strictEqual(rebooted.current.id, tv.id);
        assert.strictEqual(rebooted.forDevice(tablet).id, guest.id);
        assert.strictEqual(rebooted.forDevice(phone).id, "default");
        const queued = rebooted.changes(previous => {
            assert.strictEqual(previous.favorite, undefined);
            assert.deepStrictEqual(previous.sessions, [[2, 9]]);
            return {favorite: true, lastLaunched: 11};
        }, rebooted.forDevice(tablet));
        await rebooted.change({action: "follow", pin}, tablet);
        assert.strictEqual(rebooted.forDevice(tablet), rebooted.current);
        assert.strictEqual(rebooted.list(tablet).independent, false);
        assert.strictEqual(rebooted.list(phone).independent, true);
        const metadata = {favorite: true, sessions: [[1, 5]], players: {
            [guest.id]: {sessions: [[2, 9]]}, [tv.id]: {lastLaunched: 7}
        }};
        Object.assign(metadata, queued(metadata));
        assert.deepStrictEqual(rebooted.progress(metadata, guest), {favorite: true, lastLaunched: 11, sessions: [[2, 9]]});
        assert.deepStrictEqual(rebooted.progress(metadata), {lastLaunched: 7});
        assert.strictEqual(rebooted.progress(metadata, original), metadata);
        assert.deepStrictEqual(metadata.sessions, [[1, 5]]);

        // Following devices inherit TV restrictions. A separately selected unrestricted player does not.
        await rebooted.change({action: "switch", id: guest.id});
        await assert.rejects(rebooted.change(useDefault, tablet), /PIN/);
        await rebooted.change({action: "switch", id: tv.id}, phone);
        assert.strictEqual(rebooted.forDevice(phone).id, tv.id);
        assert.strictEqual(rebooted.forDevice(tablet).id, guest.id);
        await rebooted.change({action: "follow"}, phone);
        assert.strictEqual(rebooted.forDevice(phone), rebooted.current);
        assert.strictEqual((await fs.readJson(file)).devices, undefined);

        // Invalid mappings from disk must never be used as paths or exposed as independent players.
        const saved = await fs.readJson(file);
        await fs.writeJson(file, {...saved, devices: {[phone]: "../unsafe", [tablet]: "0".repeat(24)}});
        await rebooted.load();
        assert.strictEqual(rebooted.forDevice(phone), rebooted.current);
        assert.strictEqual(rebooted.list(tablet).independent, false);
        rebooted.follow(original);
        assert.strictEqual(rebooted.forDevice(other), rebooted.current);
        assert.strictEqual(rebooted.current.id, "default");
        console.log("Independent device, TV fallback, PIN, persistence and progress checks passed.");
    } finally {
        await fs.remove(root);
    }
}

run().catch(err => { console.error(err.stack); process.exitCode = 1; });
