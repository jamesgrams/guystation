"use strict";

window.playerProfiles = (() => {
    let active = {id: "default", name: "Default", blocked: []};

    // The station remembers a choice against this browser's random key.
    // The TV always uses its own selection, even when it shares a Chrome profile.
    function device(create = false) {
        if (isServer) return "";
        try {
            const key = localStorage.guystationPlayerDevice;
            if (/^[a-f0-9]{32}$/.test(key)) return key;
            if (create) {
                const bytes = crypto.getRandomValues(new Uint8Array(16));
                const id = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
                localStorage.guystationPlayerDevice = id;
                return id;
            }
        } catch (err) {
            if (create) throw err;
        }
        return "";
    }

    function showIcon(container, icon) {
        const animal = bookshelfAnimals.includes(icon);
        const photo = typeof icon === "string" && (icon.startsWith("data:image/jpeg;base64,") ||
            /^\/message-icon\/[a-f0-9]{40}$/.test(icon));
        container.textContent = "";
        if (!animal && !photo) {
            const user = document.createElement("i");
            user.className = "fas fa-user-circle";
            user.setAttribute("aria-hidden", "true");
            container.appendChild(user);
            return;
        }
        const image = document.createElement("img");
        image.alt = "";
        image.draggable = false;
        image.className = animal ? "player-animal" : "player-photo";
        image.onerror = () => {
            if (image.parentNode === container) showIcon(container, "");
        };
        image.src = animal ? "/assets/animals/" + icon + ".svg" : icon;
        container.appendChild(image);
    }

    function sync(player) {
        if (!player) return;
        if (player.id !== active.id || JSON.stringify(player.blocked) !== JSON.stringify(active.blocked)) {
            if (window.guystationScreensaver) window.guystationScreensaver.reset();
            // Discard save pickers and confirmations opened by a previous player.
            const modal = document.querySelector(".modal");
            if (modal && !makingRequest && !modal.querySelector("#shadow-launch-form, #remote-screencast-form, #remote-media-form[data-is-server-launched]")) {
                closeModal(true);
            }
        }
        const button = document.getElementById("open-players");
        if (active.icon !== player.icon) showIcon(button, player.icon);
        if (active.name !== player.name || active.icon !== player.icon || active.id !== player.id) {
            const field = document.querySelector(".modal #username-input");
            if (field) {
                if (active.id !== player.id) field.value = "";
                field.placeholder = player.name;
                showIcon(field.closest("label").querySelector(".message-avatar"), player.icon);
            }
        }
        active = player;
        button.title = "Players · " + active.name;
        button.setAttribute("aria-label", button.title);
    }

    function selection(row, system) {
        const button = document.getElementById("favorite-game");
        if (!button) return;
        const allowed = !!row && !row.hasAttribute("data-is-folder");
        const favorite = allowed && row.hasAttribute("data-favorite");
        button.title = favorite ? "Remove from Favorites" : "Add to Favorites";
        button.setAttribute("aria-label", button.title);
        button.setAttribute("aria-pressed", String(favorite));
        button.classList.toggle("inactive", !allowed);
        button.disabled = !allowed;
        button.onclick = !allowed ? null : () => {
            if (makingRequest) return;
            const game = decodeURIComponent(row.dataset.game);
            const parents = parentsStringToArray(row.dataset.parents);
            startRequest();
            makeRequest("POST", "/favorite", {system, game, parents, favorite: !favorite}, text => {
                standardSuccess(text, favorite ? "Removed from Favorites" : "Added to Favorites");
            }, standardFailure);
        };
    }

    function formFor(id, title) {
        const form = document.createElement("div");
        form.id = id;
        form.appendChild(createFormTitle(title));
        return form;
    }

    function note(form, message) {
        const hint = document.createElement("p");
        hint.textContent = message;
        form.appendChild(hint);
    }

    function field(form, id, label, type = "text") {
        const input = document.createElement(type === "select" ? "select" : "input");
        input.id = id;
        if (type !== "select") input.type = type;
        if (type === "password") {
            input.inputMode = "numeric";
            input.autocomplete = "off";
            input.maxLength = 8;
        }
        form.appendChild(addLabel(input, label));
        return input;
    }

    function change(list, data) {
        if (makingRequest) return;
        const choose = data.action === "switch" || data.action === "create";
        if (!isServer && choose) {
            if (!list.tv) return alertError("Restart GuyStation to enable separate device profiles.");
            try { device(true); }
            catch (err) { return alertError("Allow browser storage to choose a player on this device."); }
        }
        startRequest();
        makeRequest("POST", "/players", {...data, playerId: list.active}, text => {
            const response = JSON.parse(text);
            const changed = response.player && response.player.id !== active.id;
            const follow = data.action === "follow";
            if (follow) {
                try { localStorage.removeItem("guystationPlayerDevice"); }
                catch (err) { /* The station already removed this device's selection. */ }
            }
            standardSuccess(response, follow || choose ? null : "Players updated");
            if (follow) createToast("Following GuyStation · " + active.name);
            else if (choose) createToast((changed || isServer ? "Playing as " : "This device will keep playing as ") + active.name);
        }, standardFailure);
    }

    // Only the cropped thumbnail goes to the station. The original photo
    // and its metadata stay on the device that picked it.
    async function photoIcon(file) {
        if (file.size > 20 * 1024 * 1024) throw new Error("Choose a photo under 20 MB.");
        if (file.type === "image/svg+xml") throw new Error("Choose a photo such as a JPEG or PNG.");
        const image = new Image();
        const url = URL.createObjectURL(file);
        try {
            image.src = url;
            await image.decode();
            const size = Math.min(image.naturalWidth, image.naturalHeight);
            const canvas = document.createElement("canvas");
            canvas.width = canvas.height = 160;
            const context = canvas.getContext("2d");
            context.fillStyle = "#eee";
            context.fillRect(0, 0, 160, 160);
            context.imageSmoothingQuality = "high";
            context.drawImage(image, (image.naturalWidth - size) / 2, (image.naturalHeight - size) / 2,
                size, size, 0, 0, 160, 160);
            return canvas.toDataURL("image/jpeg", .86);
        } catch(err) {
            throw new Error("Could not read this photo. Try a JPEG or PNG.");
        } finally {
            URL.revokeObjectURL(url);
        }
    }

    function iconPicker(form, initial, save) {
        let icon = initial || "";
        const actions = document.createElement("div");
        actions.className = "player-icon-actions";
        const preview = document.createElement("span");
        preview.className = "player-avatar";
        showIcon(preview, icon);
        const presets = document.createElement("div");
        presets.id = "player-icons";
        presets.setAttribute("role", "group");
        presets.setAttribute("aria-label", "Profile icons");
        function expand(open) {
            presets.hidden = !open;
            choose.setAttribute("aria-expanded", String(open));
        }
        const choose = createButton("Choose Icon", () => {
            if (!presets.childElementCount) {
                for (const animal of ["", ...bookshelfAnimals]) {
                    const name = animal ? animal.split("-").map(word => word[0].toUpperCase() + word.slice(1)).join(" ") : "Default Icon";
                    const option = createButton("", () => {
                        icon = animal;
                        showIcon(preview, icon);
                        expand(false);
                        choose.focus();
                    });
                    option.title = name;
                    option.dataset.animal = animal;
                    option.setAttribute("aria-label", name);
                    showIcon(option, animal);
                    presets.appendChild(option);
                }
            }
            for (const option of presets.children) option.setAttribute("aria-pressed", String(option.dataset.animal === icon));
            expand(presets.hidden);
        });
        choose.setAttribute("aria-controls", presets.id);
        expand(false);

        const file = document.createElement("input");
        file.type = "file";
        file.accept = "image/*";
        file.hidden = true;
        const upload = createButton("Upload Photo", () => {
            if (navigator.userActivation && !navigator.userActivation.isActive) {
                return createToast("Choose a photo with a mouse, touchscreen or keyboard.");
            }
            file.click();
        });
        file.onchange = async () => {
            const photo = file.files[0];
            if (!photo) return;
            file.value = "";
            expand(false);
            save.disabled = upload.disabled = choose.disabled = true;
            try {
                icon = await photoIcon(photo);
                showIcon(preview, icon);
            } catch(err) {
                if (form.isConnected) createToast(err.message);
            } finally {
                save.disabled = upload.disabled = choose.disabled = false;
            }
        };
        actions.append(preview, choose, upload, file);
        form.append(actions, presets);
        return () => icon;
    }

    function editor(list, profile) {
        const form = formFor("player-editor", profile ? "Edit Player" : "Add Player");
        const name = field(form, "player-name", "Player Name");
        name.maxLength = 32;
        name.value = profile ? profile.name : "";
        const systems = document.createElement("div");
        const save = createButton(profile ? "Update" : "Add and Switch", () => {
            const blocked = Array.from(systems.querySelectorAll("input:not(:checked)"), input => input.value);
            change(list, {action: profile ? "edit" : "create", id: profile && profile.id,
                name: name.value, icon: getIcon(), blocked, pin: pin && pin.value});
        }, [name]);
        const getIcon = iconPicker(form, profile && profile.icon, save);
        if (list.hasPin) {
            note(form, "Choose the systems this player can use. Leaving a restricted profile requires the parent PIN.");
            systems.className = "player-systems";
            const title = key => shelfNames[key] || key;
            for (const key of list.systems.slice().sort((a, b) => title(a).localeCompare(title(b)))) {
                const label = document.createElement("label");
                const check = document.createElement("input");
                check.type = "checkbox";
                check.value = key;
                check.checked = !profile || !profile.blocked.includes(key);
                label.append(check, document.createTextNode(title(key)));
                systems.appendChild(label);
            }
            form.appendChild(systems);
        }
        const pin = list.hasPin && field(form, "player-pin", "Parent PIN", "password");
        form.appendChild(save);
        name.oninput();
        launchModal(form);
    }

    function parentPin(list) {
        const form = formFor("player-editor", list.hasPin ? "Change Parent PIN" : "Set Parent PIN");
        note(form, "Use 4 to 8 digits. A PIN lets you limit systems in Edit Player.");
        const old = list.hasPin && field(form, "player-pin", "Current PIN", "password");
        const pin = field(form, "player-new-pin", "New PIN", "password");
        const confirm = field(form, "player-confirm", "Confirm PIN", "password");
        form.appendChild(createButton("Save PIN", () => {
            if (pin.value !== confirm.value) return alertError("The PINs do not match.");
            change(list, {action: "pin", pin: old && old.value, newPin: pin.value});
        }, [pin, confirm]));
        if (old) form.appendChild(createButton("Remove PIN", () => {
            change(list, {action: "pin", pin: old.value, newPin: ""});
        }, [old]));
        launchModal(form);
    }

    function display() {
        if (makingRequest) return;
        startRequest();
        makeRequest("GET", "/players", {omitSystems: true}, text => {
            endRequest();
            const list = JSON.parse(text).players;
            const current = list.profiles.find(p => p.id === list.active);
            const form = formFor("player-profiles", "Players");
            if (isServer) note(form, "Playing as " + current.name + " on GuyStation. Devices following GuyStation will switch too.");
            else if (list.independent) note(form, "Playing as " + current.name + " on this device. Choose Follow GuyStation to use the same player as the server.");
            else note(form, "Following GuyStation as " + current.name + ". Choose a player to use on this device only.");
            const select = field(form, "player-select", "Player", "select");
            for (const p of list.profiles) select.add(new Option(p.name, p.id));
            select.value = current.id;
            const preview = document.createElement("span");
            preview.className = "player-avatar";
            select.before(preview);
            const selected = () => list.profiles[select.selectedIndex];
            const following = !isServer && list.tv && !list.independent;
            if (list.profiles.length > 1 || following || list.independent) {
                const pin = current.blocked.length && field(form, "player-pin", "Parent PIN", "password");
                const use = createButton("Switch Player", () => {
                    change(list, {action: "switch", id: select.value, pin: pin && pin.value});
                });
                select.onchange = () => {
                    showIcon(preview, selected().icon);
                    use.textContent = following && select.value === list.active ? "Keep on This Device" : "Switch Player";
                    use.disabled = !following && select.value === list.active;
                    use.classList.toggle("inactive", use.disabled);
                };
                select.onchange();
                form.appendChild(use);
                if (!isServer && list.independent) {
                    form.appendChild(createButton("Follow GuyStation", () => change(list, {action: "follow", pin: pin && pin.value})));
                }
            } else showIcon(preview, current.icon);
            form.appendChild(createButton("Add Player", () => editor(list)));
            form.appendChild(createButton("Edit Player", () => editor(list, selected())));
            form.appendChild(createButton(list.hasPin ? "Change Parent PIN" : "Set Parent PIN", () => parentPin(list)));
            launchModal(form);
        }, standardFailure);
    }

    return {id: () => active.id, restricted: () => active.blocked.length > 0,
        sender: () => ({name: active.name, icon: active.icon}), showIcon, device, display, sync, selection};
})();
