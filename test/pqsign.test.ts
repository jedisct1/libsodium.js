import { expect, test } from "bun:test";

import { init } from "./test_helper.ts";

const sodium = await init();

const schemes = [
	{
		prefix: "crypto_pqsign_mldsa44",
		keyType: "ml-dsa-44",
		signatureBytes: 2420,
		publicKeyBytes: 1312,
		secretKeyBytes: 2560,
		seedBytes: 32,
	},
	{
		prefix: "crypto_pqsign_slhdsa_sha2128s",
		keyType: "slh-dsa-sha2-128s",
		signatureBytes: 7856,
		publicKeyBytes: 32,
		secretKeyBytes: 64,
		seedBytes: 48,
	},
];

test("crypto_pqsign_mldsa44_seed_keypair matches the ACVP vector", () => {
	const seed = sodium.from_hex(
		"7194b13c95231010afd2c909992bd2003ba6f437c3886bdbe3f6b867a14ba161",
	);
	const { publicKey, privateKey } =
		sodium.crypto_pqsign_mldsa44_seed_keypair(seed);
	expect(sodium.crypto_hash_sha256(publicKey, "hex")).toBe(
		"838b88b6ac41e2c60698173e08ca173d0b0d2839205806e56a8a3d53195f3a03",
	);
	expect(sodium.crypto_hash_sha256(privateKey, "hex")).toBe(
		"1c911d163cd0a5563e06f22403f7e16334fee17c2abb66f11ddf39ca6307ec58",
	);
});

test("crypto_pqsign_slhdsa_sha2128s_seed_keypair matches the ACVP vector", () => {
	const expectedPrivateKey =
		"9ae2f36b1eb8295acdaa5589d996788f06977d16ac51524d770152e02de29c8a" +
		"db30f66d17e197683997000bc98342af9b0862379ca9f32edb1a2ef3a9262207";
	const seed = sodium.from_hex(expectedPrivateKey).subarray(0, 48);
	const { publicKey, privateKey } =
		sodium.crypto_pqsign_slhdsa_sha2128s_seed_keypair(seed, "hex");
	expect(privateKey).toBe(expectedPrivateKey);
	expect(publicKey).toBe(expectedPrivateKey.slice(64));
});

for (const scheme of schemes) {
	const { prefix } = scheme;
	const keypair = sodium[`${prefix}_keypair`];
	const seedKeypair = sodium[`${prefix}_seed_keypair`];
	const sign = sodium[`${prefix}_detached`];
	const signCtx = sodium[`${prefix}_detached_ctx`];
	const verify = sodium[`${prefix}_verify_detached`];
	const verifyCtx = sodium[`${prefix}_verify_detached_ctx`];
	const message = sodium.from_string("message to sign");

	test(`${prefix} constants`, () => {
		expect(sodium[`${prefix}_BYTES`]).toBe(scheme.signatureBytes);
		expect(sodium[`${prefix}_PUBLICKEYBYTES`]).toBe(scheme.publicKeyBytes);
		expect(sodium[`${prefix}_SECRETKEYBYTES`]).toBe(scheme.secretKeyBytes);
		expect(sodium[`${prefix}_SEEDBYTES`]).toBe(scheme.seedBytes);
		expect(sodium[`${prefix}_CONTEXTBYTES_MAX`]).toBe(255);
		expect(sodium[`${prefix}_MESSAGEBYTES_MAX`]).toBe(
			0xffffffff - scheme.signatureBytes,
		);
	});

	test(`${prefix} signs and verifies`, () => {
		const { publicKey, privateKey, keyType } = keypair();
		expect(keyType).toBe(scheme.keyType);
		expect(publicKey.length).toBe(scheme.publicKeyBytes);
		expect(privateKey.length).toBe(scheme.secretKeyBytes);

		const signature = sign(message, privateKey);
		expect(signature.length).toBe(scheme.signatureBytes);
		expect(verify(signature, message, publicKey)).toBe(true);
		expect(verify(signature, "another message", publicKey)).toBe(false);
		expect(verify(signature, message, keypair().publicKey)).toBe(false);

		signature[0] ^= 1;
		expect(verify(signature, message, publicKey)).toBe(false);
	});

	test(`${prefix} binds signatures to the context`, () => {
		const { publicKey, privateKey } = keypair();

		const signature = signCtx(message, "app v1", privateKey);
		expect(verifyCtx(signature, message, "app v1", publicKey)).toBe(true);
		expect(verifyCtx(signature, message, "app v2", publicKey)).toBe(false);
		expect(verify(signature, message, publicKey)).toBe(false);

		const withoutContext = sign(message, privateKey);
		expect(verifyCtx(withoutContext, message, "", publicKey)).toBe(true);
	});

	test(`${prefix} limits the context length, not the message length`, () => {
		const { publicKey, privateKey } = keypair();
		const longest = new Uint8Array(255);
		const tooLong = new Uint8Array(256);

		const signature = signCtx(tooLong, longest, privateKey);
		expect(verifyCtx(signature, tooLong, longest, publicKey)).toBe(true);
		expect(verifyCtx(signature, longest, tooLong, publicKey)).toBe(false);
		expect(() => signCtx(message, tooLong, privateKey)).toThrow(
			"ctx is longer than 255 bytes",
		);
	});

	test(`${prefix} rejects invalid inputs`, () => {
		const { publicKey, privateKey } = keypair();
		const signature = new Uint8Array(scheme.signatureBytes);

		expect(() => seedKeypair(new Uint8Array(scheme.seedBytes - 1))).toThrow(
			"invalid seed length",
		);
		expect(() => sign(message, privateKey.subarray(1))).toThrow(
			"invalid privateKey length",
		);
		expect(() => signCtx(message, undefined, privateKey)).toThrow(
			"ctx cannot be null or undefined",
		);
		expect(() => verify(signature.subarray(1), message, publicKey)).toThrow(
			"invalid signature length",
		);
		expect(() => verify(signature, message, publicKey.subarray(1))).toThrow(
			"invalid publicKey length",
		);

		const malformedKey = new Uint8Array(scheme.secretKeyBytes).fill(0xff);
		expect(() => sign(message, malformedKey)).toThrow("invalid key");
	});
}

test("the standard build includes SLH-DSA but not ML-DSA", async () => {
	const standard = require("../dist/browsers/sodium");
	await standard.ready;

	const { publicKey, privateKey } =
		standard.crypto_pqsign_slhdsa_sha2128s_keypair();
	const signature = standard.crypto_pqsign_slhdsa_sha2128s_detached(
		"message",
		privateKey,
	);
	expect(
		standard.crypto_pqsign_slhdsa_sha2128s_verify_detached(
			signature,
			"message",
			publicKey,
		),
	).toBe(true);
	expect(standard.crypto_pqsign_mldsa44_keypair).toBeUndefined();
});
