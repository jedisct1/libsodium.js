import { expect, test } from "bun:test";

import constants from "../wrapper/constants.json";

const SIZE_MAX = 0xffffffff;

for (const build of ["browsers", "browsers-sumo"]) {
	const sodium = require(`../dist/${build}/sodium`);
	await sodium.ready;

	test(`${build}: integer constants are never negative`, () => {
		const available = constants.filter(
			({ name, type }) => type === "uint" && name in sodium,
		);
		expect(available.length).toBeGreaterThan(0);
		for (const { name } of available) {
			expect(sodium[name], name).toBeGreaterThanOrEqual(0);
		}
	});

	test(`${build}: message size limits match the C library`, () => {
		expect(sodium.crypto_sign_MESSAGEBYTES_MAX).toBe(
			SIZE_MAX - sodium.crypto_sign_BYTES,
		);
		expect(sodium.crypto_secretbox_MESSAGEBYTES_MAX).toBe(
			SIZE_MAX - sodium.crypto_secretbox_MACBYTES,
		);
		expect(sodium.crypto_aead_aegis256_MESSAGEBYTES_MAX).toBe(
			SIZE_MAX - sodium.crypto_aead_aegis256_ABYTES,
		);
	});

	test(`${build}: small limits are unchanged`, () => {
		expect(sodium.crypto_generichash_BYTES_MAX).toBe(64);
		expect(sodium.crypto_kdf_hkdf_sha256_BYTES_MAX).toBe(8160);
		expect(sodium.crypto_pqsign_slhdsa_sha2128s_CONTEXTBYTES_MAX).toBe(255);
	});
}

test("password hashing limits match the C library", () => {
	const sodium = require("../dist/browsers-sumo/sodium");
	expect(sodium.crypto_pwhash_BYTES_MAX).toBe(0xffffffff);
	expect(sodium.crypto_pwhash_PASSWD_MAX).toBe(0xffffffff);
	expect(sodium.crypto_pwhash_OPSLIMIT_MAX).toBe(0xffffffff);
	expect(sodium.crypto_pwhash_MEMLIMIT_MAX).toBe(0x80000000);
});
