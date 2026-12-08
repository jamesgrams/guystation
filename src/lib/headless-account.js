const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Resolve the player account separately from the privileges needed to run the host.
module.exports = function headlessAccount(checkout) {
    const current = os.userInfo();
    let username = process.env.GUYSTATION_USER;
    if( !username && process.env.SUDO_USER !== "root" ) username = process.env.SUDO_USER;
    if( !username && current.uid !== 0 ) return current;
    if( !username ) {
        const login = spawnSync("logname", { encoding: "utf8" });
        if( login.status === 0 && login.stdout.trim() !== "root" ) username = login.stdout.trim();
    }

    const args = username ? ["--", "passwd", username] : ["passwd"];
    const passwd = execFileSync("getent", args, { encoding: "utf8" });
    const accounts = passwd.trimEnd().split("\n").map(line => {
        const [name, , uid, , , homedir] = line.split(":");
        return { username: name, uid: Number(uid), homedir };
    });
    if( username ) return accounts[0];

    // A root boot service can have neither a sudo caller nor a login session.
    // The documented installation lives in the player's home, even when root owns the checkout.
    const users = accounts.filter(account => account.uid !== 0 && account.homedir && account.homedir !== "/");
    const enclosingHomes = users.filter(account => checkout === account.homedir || checkout.startsWith(account.homedir + path.sep));
    const checkoutOwner = fs.statSync(checkout).uid;
    return enclosingHomes.sort((a, b) => b.homedir.length - a.homedir.length)[0]
        || users.find(account => account.homedir === process.env.HOME)
        || users.find(account => account.uid === checkoutOwner)
        || current;
};
