import { generateKeyPairSync, randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { lock, open } from "@/scripts/backup-crypto.mjs";

const pair = () =>
    generateKeyPairSync("rsa", {
        modulusLength: 4096,
        publicKeyEncoding: { type: "spki", format: "pem" },
        privateKeyEncoding: { type: "pkcs8", format: "pem" },
    });

it("a backup opens only with its own key, and only when nothing was changed", { timeout: 60_000 }, () => {
    const [mine, other] = [pair(), pair()];
    const data = randomBytes(100_000);
    const file = lock(data, mine.publicKey);
    expect(file.includes(data.subarray(0, 32))).toBe(false);
    expect(open(file, mine.privateKey).equals(data)).toBe(true);
    expect(() => open(file, other.privateKey)).toThrow();
    const damaged = Buffer.from(file);
    damaged[damaged.length - 1] ^= 1;
    expect(() => open(damaged, mine.privateKey)).toThrow();
    expect(() => open(file.subarray(0, -10), mine.privateKey)).toThrow();
});
