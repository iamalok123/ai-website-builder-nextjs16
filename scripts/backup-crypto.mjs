#!/usr/bin/env node
/**
 * Locks and opens database backups. This repository is public, so a backup is encrypted before it is
 * stored: anyone can lock one with the public key, only the private key opens it.
 *
 *   node scripts/backup-crypto.mjs keygen <private-key-file>
 *   node scripts/backup-crypto.mjs lock   <in> <out>
 *   node scripts/backup-crypto.mjs open   <in> <out> <private-key-file>
 *
 * File layout: "ZBK1", the locked AES key (512 bytes), nonce (12), tag (16), then the data.
 */
import { constants, createCipheriv, createDecipheriv, generateKeyPairSync, privateDecrypt, publicEncrypt, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PUBLIC_KEY = fileURLToPath(new URL("./backup-key.pub", import.meta.url));
const MAGIC = Buffer.from("ZBK1");
const LOCKED_KEY_BYTES = 512;
const rsa = (key) => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" });

export function lock(data, publicKey) {
    const key = randomBytes(32);
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, nonce);
    const body = Buffer.concat([cipher.update(data), cipher.final()]);
    return Buffer.concat([MAGIC, publicEncrypt(rsa(publicKey), key), nonce, cipher.getAuthTag(), body]);
}

export function open(file, privateKey) {
    if (!file.subarray(0, 4).equals(MAGIC)) throw new Error("This is not a Zephyre backup.");
    let at = MAGIC.length;
    const take = (bytes) => file.subarray(at, (at += bytes));
    const key = privateDecrypt(rsa(privateKey), take(LOCKED_KEY_BYTES));
    const decipher = createDecipheriv("aes-256-gcm", key, take(12));
    decipher.setAuthTag(take(16));
    // Throws when even one byte was changed or is missing.
    return Buffer.concat([decipher.update(file.subarray(at)), decipher.final()]);
}

function run([action, from, to, keyFile]) {
    if (action === "keygen" && from) {
        if (existsSync(from) || existsSync(PUBLIC_KEY)) throw new Error("A key already exists. A new one could not open older backups.");
        const { publicKey, privateKey } = generateKeyPairSync("rsa", {
            modulusLength: LOCKED_KEY_BYTES * 8,
            publicKeyEncoding: { type: "spki", format: "pem" },
            privateKeyEncoding: { type: "pkcs8", format: "pem" },
        });
        writeFileSync(from, privateKey, { flag: "wx", mode: 0o600 });
        writeFileSync(PUBLIC_KEY, publicKey, { flag: "wx" });
    } else if (action === "lock" && to) writeFileSync(to, lock(readFileSync(from), readFileSync(PUBLIC_KEY)));
    else if (action === "open" && keyFile) writeFileSync(to, open(readFileSync(from), readFileSync(keyFile)));
    else throw new Error("Use: keygen <key> | lock <in> <out> | open <in> <out> <key>");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    try {
        run(process.argv.slice(2));
        console.log("Done.");
    } catch (err) {
        console.error(err.message);
        process.exit(1);
    }
}
