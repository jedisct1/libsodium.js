import { expect, test } from "bun:test";
import { webcrypto } from "node:crypto";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createContext, runInContext } from "node:vm";

// biome-ignore lint/suspicious/noExplicitAny: Both generated module formats expose their runtime API after ready.
type Sodium = any;

const keyHex =
	"808182838485868788898a8b8c8d8e8f909192939495969798999a9b9c9d9e9f";

// These vectors were computed with native libsodium.
const subkeys = [
	[1n, "bce6fcf118cac2691bb23975a63dfac02282c1cd5de6ab9febcbb0ec4348181b"],
	[
		0x100000000n,
		"19d639057a80a17a60ced83b10e716e2b620b198ca8cbdec100556d61b9c5002",
	],
	[
		0xffffffffffffffffn,
		"f3a1aa079d58c543a8c32a3b3afe468af2ec93eee2de0ccb75f9b92638a109c0",
	],
	[
		0x8000000080000000n,
		"7bd94067ceedae9589e983caeca42af751466d35ee86373bedba5afe669f7eef",
	],
] as const;

function checkPublicApi(sodium: Sodium) {
	const key = sodium.from_hex(keyHex);
	for (const [id, expected] of subkeys) {
		expect(
			sodium.crypto_kdf_derive_from_key(32, id, "NaClTest", key, "hex"),
		).toBe(expected);
	}
	for (const id of [0, 1, 0x7fffffff]) {
		expect(
			sodium.crypto_kdf_derive_from_key(32, id, "NaClTest", key, "hex"),
		).toBe(
			sodium.crypto_kdf_derive_from_key(32, BigInt(id), "NaClTest", key, "hex"),
		);
	}
	for (const id of [-1, 1.5, 0x80000000, NaN, "1", -1n, 1n << 64n]) {
		expect(() =>
			sodium.crypto_kdf_derive_from_key(32, id, "NaClTest", key),
		).toThrow();
	}

	const message = sodium.from_string("ABI regression");
	const nonce = sodium.from_hex(
		"000102030405060708090a0b0c0d0e0f1011121314151617",
	);
	const ciphertext = sodium.crypto_secretbox_easy(message, nonce, key);
	expect(sodium.to_hex(ciphertext)).toBe(
		"4be92f555b08ff2d5c8c34fd25d42d8245c9c0af15ae4fe5318b633d252a",
	);
	expect(
		sodium.crypto_secretbox_open_easy(ciphertext, nonce, key, "text"),
	).toBe("ABI regression");
	const detached = sodium.crypto_secretbox_detached(message, nonce, key);
	expect(Object.keys(detached).sort()).toEqual(["cipher", "mac"]);
	expect(sodium.to_hex(detached.mac) + sodium.to_hex(detached.cipher)).toBe(
		sodium.to_hex(ciphertext),
	);
	ciphertext[0] ^= 1;
	expect(() =>
		sodium.crypto_secretbox_open_easy(ciphertext, nonce, key),
	).toThrow();
	const empty = sodium.from_hex("");
	expect(
		sodium.crypto_secretbox_open_easy(
			sodium.crypto_secretbox_easy(empty, nonce, key),
			nonce,
			key,
		),
	).toHaveLength(0);

	const hashMessage =
		"Science, math, technology, engineering, and compassion for others.";
	const hash =
		"47c1fdbde32b30b9c54dd47cf88ba92d2d05df1265e342c9563ed56aee84ab02";
	expect(sodium.crypto_generichash(32, hashMessage, null, "hex")).toBe(hash);
	const state = sodium.crypto_generichash_init(null, 32);
	sodium.crypto_generichash_update(state, hashMessage.slice(0, 16));
	sodium.crypto_generichash_update(state, hashMessage.slice(16));
	expect(sodium.crypto_generichash_final(state, 32, "hex")).toBe(hash);
}

for (const sumo of [false, true]) {
	const variant = sumo ? "sumo" : "standard";
	const suffix = sumo ? "-sumo" : "";
	const coreName = `libsodium${suffix}`;

	test(`${variant} ESM uses the local WebAssembly core with the same public API`, async () => {
		const directory = resolve(`dist/modules${suffix}-esm`);
		const source = readFileSync(`${directory}/libsodium-wrappers.mjs`, "utf8");
		const coreUrl = pathToFileURL(`${directory}/${coreName}.mjs`).href;
		const coreImport = new RegExp(`from\\s*["']${coreName}["']`);
		expect(source).toMatch(coreImport);
		const localSource = source.replace(coreImport, `from "${coreUrl}"`);
		mkdirSync("tmp", { recursive: true });
		const temporaryDirectory = mkdtempSync(resolve("tmp/wasm-abi-"));
		try {
			const wrapperPath = `${temporaryDirectory}/wrapper.mjs`;
			writeFileSync(wrapperPath, localSource);
			const { default: sodium } = await import(pathToFileURL(wrapperPath).href);
			await sodium.ready;
			expect(sodium.libsodium._crypto_secretbox_easy.length).toBe(5);
			expect(sodium.libsodium._crypto_secretbox_easy.toString()).toContain(
				"[native code]",
			);
			checkPublicApi(sodium);
		} finally {
			rmSync(temporaryDirectory, { recursive: true, force: true });
		}
	});

	test(`${variant} CommonJS uses WebAssembly without falling back`, async () => {
		let instantiations = 0;
		let fallbacks = 0;
		const wasm = Object.create(WebAssembly);
		wasm.instantiate = async (
			...args: Parameters<typeof WebAssembly.instantiate>
		) => {
			const result = await WebAssembly.instantiate(...args);
			instantiations++;
			return result;
		};
		const core: Sodium = {};
		const context = createContext({
			exports: core,
			crypto: webcrypto,
			TextDecoder,
			TextEncoder: undefined,
			setTimeout,
			WebAssembly: wasm,
		});
		runInContext(
			readFileSync(`dist/modules${suffix}/${coreName}.js`, "utf8"),
			context,
		);
		core.useBackupModule = () => {
			fallbacks++;
			throw new Error("Unexpected asm.js fallback");
		};
		const sodium: Sodium = {};
		context.exports = sodium;
		context.require = (name: string) => {
			expect(name).toBe(coreName);
			return core;
		};
		runInContext(
			readFileSync(`dist/modules${suffix}/libsodium-wrappers.js`, "utf8"),
			context,
		);
		await sodium.ready;
		expect(instantiations).toBe(1);
		expect(fallbacks).toBe(0);
		expect(core._crypto_secretbox_easy.length).toBe(5);
		checkPublicApi(sodium);
	});

	test(`${variant} browser wrappers preserve the public API in the asm.js fallback`, async () => {
		const context = createContext({
			crypto: webcrypto,
			TextDecoder,
			TextEncoder: undefined,
			setTimeout,
			WebAssembly,
		});
		context.window = context;
		context.self = context;
		runInContext(
			readFileSync(`dist/modules${suffix}/${coreName}.js`, "utf8"),
			context,
		);
		await context.libsodium.ready;
		context.libsodium._crypto_secretbox_easy = Object.defineProperty(
			() => {
				throw new Error("Force the wrapper self-test to use asm.js");
			},
			"length",
			{ value: 5 },
		);
		let fallbacks = 0;
		const fallback = context.libsodium.useBackupModule;
		context.libsodium.useBackupModule = () => {
			fallbacks++;
			return fallback();
		};
		context.WebAssembly = undefined;
		runInContext(
			readFileSync(`dist/modules${suffix}/libsodium-wrappers.js`, "utf8"),
			context,
		);
		await context.sodium.ready;
		expect(fallbacks).toBe(1);
		expect(context.sodium.libsodium._crypto_secretbox_easy.length).toBe(6);
		checkPublicApi(context.sodium);
		context.BigInt = undefined;
		expect(
			context.sodium.crypto_kdf_derive_from_key(
				32,
				1,
				"NaClTest",
				context.sodium.from_hex(keyHex),
				"hex",
			),
		).toBe(subkeys[0][1]);
	});
}
