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

test("crypto_secretbox_easy buffers get zeroed", () => {
	const key = sodium.randombytes_buf(sodium.crypto_secretbox_KEYBYTES);
	const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
	sodium.crypto_secretbox_easy(sodium.from_string("hello"), nonce, key);
});

test("crypto_kem_enc buffers get zeroed", () => {
	const keypair = sodium.crypto_kem_keypair();
	sodium.crypto_kem_enc(keypair.publicKey);
});

test("sodium.pad buffers get zeroed", () => {
	sodium.pad(sodium.from_string("plaintext"), 16);
});

function failAllocationsOfSize(size: number) {
	const trackingMalloc = sodium.libsodium._malloc;
	sodium.libsodium._malloc = (n: number) =>
		n === size ? 0 : trackingMalloc(n);
}

test("buffers get zeroed when an output allocation fails", () => {
	const key = sodium.crypto_secretbox_keygen();
	const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
	const message = sodium.from_string("hello");
	failAllocationsOfSize(message.length + sodium.crypto_secretbox_MACBYTES);

	expect(() => sodium.crypto_secretbox_easy(message, nonce, key)).toThrow();
	expect(sizes.size).toBe(0);
});

test("buffers get zeroed when a state allocation fails", () => {
	const key = sodium.crypto_secretstream_xchacha20poly1305_keygen();
	const header = sodium.randombytes_buf(
		sodium.crypto_secretstream_xchacha20poly1305_HEADERBYTES,
	);
	failAllocationsOfSize(
		sodium.libsodium._crypto_secretstream_xchacha20poly1305_statebytes(),
	);

	expect(() =>
		sodium.crypto_secretstream_xchacha20poly1305_init_pull(header, key),
	).toThrow();
	expect(sizes.size).toBe(0);
});

test("buffers and states get zeroed when formatting the output fails", () => {
	const key = sodium.crypto_secretstream_xchacha20poly1305_keygen();

	// The random header is almost never valid UTF-8, so the "text" output can't be decoded.
	expect(() =>
		sodium.crypto_secretstream_xchacha20poly1305_init_push(key, "text"),
	).toThrow(TypeError);
	expect(sizes.size).toBe(0);
});
