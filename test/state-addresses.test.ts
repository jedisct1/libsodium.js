import { afterEach, beforeEach, expect, test } from "bun:test";

import { init } from "./test_helper.ts";

const sodium = await init();

// Monkey patch to verify freed memory is zeroed
const sizes = new Map<number, number>();
let origMalloc: (size: number) => number;
let origFree: (addr: number) => void;

beforeEach(() => {
	sizes.clear();
	origMalloc = sodium.libsodium._malloc;
	origFree = sodium.libsodium._free;
	sodium.libsodium._malloc = (size: number) => {
		const addr = origMalloc(size);
		sizes.set(addr, size);
		return addr;
	};
	sodium.libsodium._free = (addr: number) => {
		const size = sizes.get(addr);
		if (size != null) {
			const region = sodium.libsodium.HEAPU8.subarray(addr, addr + size);
			expect(region.every((b: number) => b === 0)).toBe(true);
			sizes.delete(addr);
		}
		origFree(addr);
	};
});

afterEach(() => {
	sodium.libsodium._malloc = origMalloc;
	sodium.libsodium._free = origFree;
});

test("free rejects invalid addresses", () => {
	for (const bad of [undefined, null, NaN, 0, -1, 1.5, "foo", true]) {
		expect(() => sodium.free(bad)).toThrow(TypeError);
	}
});

test("crypto_xof_shake128_update rejects invalid addresses", () => {
	const message = sodium.from_string("hello");
	for (const bad of [undefined, null, NaN, 0, -1, 1.5, "foo", true]) {
		expect(() => sodium.crypto_xof_shake128_update(bad, message)).toThrow(
			TypeError,
		);
	}
});

test("free accepts valid state", () => {
	const state = sodium.crypto_xof_shake128_init();
	sodium.crypto_xof_shake128_update(state, sodium.from_string("data"));
	expect(() => sodium.free(state)).not.toThrow();
});

test("free rejects double-free", () => {
	const state = sodium.crypto_xof_shake128_init();
	sodium.free(state);
	expect(() => sodium.free(state)).toThrow(Error);
});

test("free rejects untracked state", () => {
	const garbage = sodium.libsodium._malloc(256);
	expect(() => sodium.free(garbage)).toThrow(Error);
	// Manually zero because `garbage` is untracked
	sodium.libsodium.HEAPU8.fill(0, garbage, garbage + 256);
	sodium.libsodium._free(garbage);
});

test("crypto_sign_final_create accepts valid state", () => {
	const message = sodium.from_string("hello");
	const keypair = sodium.crypto_sign_keypair();
	const state = sodium.crypto_sign_init();
	sodium.crypto_sign_update(state, message);
	expect(() =>
		sodium.crypto_sign_final_create(state, keypair.privateKey),
	).not.toThrow();
});

test("crypto_xof_shake128_update rejects untracked state", () => {
	const garbage = sodium.libsodium._malloc(256);
	const message = sodium.from_string("hello");
	expect(() => sodium.crypto_xof_shake128_update(garbage, message)).toThrow(
		Error,
	);
	// Manually zero because `garbage` is untracked
	sodium.libsodium.HEAPU8.fill(0, garbage, garbage + 256);
	sodium.libsodium._free(garbage);
});

test("crypto_xof_shake128_update rejects freed state", () => {
	const message = sodium.from_string("hello");
	const state = sodium.crypto_xof_shake128_init();
	sodium.free(state);
	expect(() => sodium.crypto_xof_shake128_update(state, message)).toThrow(
		Error,
	);
});

test("crypto_sign_final_create rejects double-final", () => {
	const message = sodium.from_string("hello");
	const keypair = sodium.crypto_sign_keypair();
	const state = sodium.crypto_sign_init();
	sodium.crypto_sign_update(state, message);
	sodium.crypto_sign_final_create(state, keypair.privateKey);
	expect(() =>
		sodium.crypto_sign_final_create(state, keypair.privateKey),
	).toThrow(Error);
});

// One entry per kind of state: how to create one and how to feed it a chunk.
const stateKinds: {
	name: string;
	init: () => number;
	update: (state: number, chunk: Uint8Array) => unknown;
}[] = [
	{
		name: "hash_sha256",
		init: () => sodium.crypto_hash_sha256_init(),
		update: (s, c) => sodium.crypto_hash_sha256_update(s, c),
	},
	{
		name: "hash_sha512",
		init: () => sodium.crypto_hash_sha512_init(),
		update: (s, c) => sodium.crypto_hash_sha512_update(s, c),
	},
	{
		name: "hash_sha3256",
		init: () => sodium.crypto_hash_sha3256_init(),
		update: (s, c) => sodium.crypto_hash_sha3256_update(s, c),
	},
	{
		name: "hash_sha3512",
		init: () => sodium.crypto_hash_sha3512_init(),
		update: (s, c) => sodium.crypto_hash_sha3512_update(s, c),
	},
	{
		name: "generichash",
		init: () => sodium.crypto_generichash_init(null, 32),
		update: (s, c) => sodium.crypto_generichash_update(s, c),
	},
	{
		name: "auth_hmacsha256",
		init: () =>
			sodium.crypto_auth_hmacsha256_init(
				sodium.crypto_auth_hmacsha256_keygen(),
			),
		update: (s, c) => sodium.crypto_auth_hmacsha256_update(s, c),
	},
	{
		name: "auth_hmacsha512",
		init: () =>
			sodium.crypto_auth_hmacsha512_init(
				sodium.crypto_auth_hmacsha512_keygen(),
			),
		update: (s, c) => sodium.crypto_auth_hmacsha512_update(s, c),
	},
	{
		name: "auth_hmacsha512256",
		init: () =>
			sodium.crypto_auth_hmacsha512256_init(
				sodium.crypto_auth_hmacsha512256_keygen(),
			),
		update: (s, c) => sodium.crypto_auth_hmacsha512256_update(s, c),
	},
	{
		name: "onetimeauth",
		init: () =>
			sodium.crypto_onetimeauth_init(sodium.crypto_onetimeauth_keygen()),
		update: (s, c) => sodium.crypto_onetimeauth_update(s, c),
	},
	{
		name: "sign",
		init: () => sodium.crypto_sign_init(),
		update: (s, c) => sodium.crypto_sign_update(s, c),
	},
	{
		name: "xof_shake128",
		init: () => sodium.crypto_xof_shake128_init(),
		update: (s, c) => sodium.crypto_xof_shake128_update(s, c),
	},
	{
		name: "xof_shake256",
		init: () => sodium.crypto_xof_shake256_init(),
		update: (s, c) => sodium.crypto_xof_shake256_update(s, c),
	},
	{
		name: "xof_turboshake128",
		init: () => sodium.crypto_xof_turboshake128_init(),
		update: (s, c) => sodium.crypto_xof_turboshake128_update(s, c),
	},
	{
		name: "xof_turboshake256",
		init: () => sodium.crypto_xof_turboshake256_init(),
		update: (s, c) => sodium.crypto_xof_turboshake256_update(s, c),
	},
	{
		name: "kdf_hkdf_sha256",
		init: () => sodium.crypto_kdf_hkdf_sha256_extract_init(null),
		update: (s, c) => sodium.crypto_kdf_hkdf_sha256_extract_update(s, c),
	},
	{
		name: "kdf_hkdf_sha512",
		init: () => sodium.crypto_kdf_hkdf_sha512_extract_init(null),
		update: (s, c) => sodium.crypto_kdf_hkdf_sha512_extract_update(s, c),
	},
	{
		name: "secretstream_xchacha20poly1305",
		init: () =>
			sodium.crypto_secretstream_xchacha20poly1305_init_push(
				sodium.crypto_secretstream_xchacha20poly1305_keygen(),
			).state,
		update: (s, c) =>
			sodium.crypto_secretstream_xchacha20poly1305_push(
				s,
				c,
				null,
				sodium.crypto_secretstream_xchacha20poly1305_TAG_MESSAGE,
			),
	},
];

test("a state created by one primitive is rejected by every other primitive", () => {
	const chunk = sodium.from_string("hello");
	for (const owner of stateKinds) {
		for (const other of stateKinds) {
			if (other === owner) continue;
			const state = owner.init();
			expect(
				() => other.update(state, chunk),
				`${owner.name} state passed to the ${other.name} update`,
			).toThrow(Error);
			// the rejected call must leave the state valid for its owner
			expect(() => owner.update(state, chunk)).not.toThrow();
			sodium.free(state);
		}
	}
});

test("a state passed to the wrong primitive does not corrupt other states", () => {
	const message = sodium.from_string("the quick brown fox jumps");
	const expected = sodium.crypto_hash_sha256(message);
	const small = sodium.crypto_hash_sha256_init();
	const victim = sodium.crypto_hash_sha256_init();
	sodium.crypto_hash_sha256_update(
		victim,
		sodium.from_string("the quick brown fox "),
	);
	// sha512 states are larger than sha256 states: this used to write past `small`
	expect(() =>
		sodium.crypto_hash_sha512_update(small, new Uint8Array(130)),
	).toThrow(Error);
	sodium.crypto_hash_sha256_update(victim, sodium.from_string("jumps"));
	expect(sodium.crypto_hash_sha256_final(victim)).toEqual(expected);
	sodium.free(small);
});
