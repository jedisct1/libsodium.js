import { expect, test } from "bun:test";
import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { createContext, runInContext } from "node:vm";

// biome-ignore lint/suspicious/noExplicitAny: The API is attached at runtime.
type Sodium = any;

function loadAsCommonJs(build: string, core: Sodium = {}): Sodium {
	const module = { exports: core };
	const context = createContext({
		module,
		exports: core,
		crypto: webcrypto,
		TextDecoder,
		setTimeout,
		WebAssembly,
	});
	runInContext(readFileSync(`dist/${build}/sodium.js`, "utf8"), context);
	return module.exports;
}

for (const build of ["browsers", "browsers-sumo"]) {
	test(`${build}: the CommonJS exports don't include the core functions`, async () => {
		const sodium = loadAsCommonJs(build);
		await sodium.ready;
		expect(sodium.symbols()).toContain("crypto_secretbox_easy");
		expect(sodium.symbols()).not.toContain("_crypto_secretbox_easy");
		expect(sodium.libsodium._crypto_secretbox_easy).toBeFunction();
	});

	test(`${build}: the CommonJS exports survive the asm.js fallback`, async () => {
		const name = "_crypto_secretbox_easy";
		const core = Object.defineProperty({}, name, {
			configurable: true,
			enumerable: true,
			set(original) {
				const broken = () => {
					throw new Error("Force the wrapper self-test to use asm.js");
				};
				Object.defineProperty(core, name, {
					configurable: true,
					enumerable: true,
					writable: true,
					value: Object.defineProperty(broken, "length", {
						value: original.length,
					}),
				});
			},
		});
		const sodium = loadAsCommonJs(build, core);
		const symbols = sodium.symbols();
		await sodium.ready;

		expect(sodium.symbols()).toEqual(expect.arrayContaining(symbols));
		expect(sodium.libsodium[name].toString()).not.toContain("[native code]");

		const key = sodium.randombytes_buf(sodium.crypto_secretbox_KEYBYTES);
		const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
		const ciphertext = sodium.crypto_secretbox_easy("message", nonce, key);
		expect(
			sodium.crypto_secretbox_open_easy(ciphertext, nonce, key, "text"),
		).toBe("message");
	});
}

for (const build of ["browsers", "browsers-sumo"]) {
	test(`${build}: the process keeps running without WebAssembly`, () => {
		const script = `
			globalThis.WebAssembly = undefined;
			const sodium = require("./dist/${build}/sodium.js");
			sodium.ready.then(() => setTimeout(() => {
				console.log(sodium.crypto_generichash(16, "message", null, "hex"));
			}, 50));
		`;
		const { exitCode, stdout } = Bun.spawnSync([
			process.execPath,
			"-e",
			script,
		]);
		expect(stdout.toString().trim()).toMatch(/^[0-9a-f]{32}$/);
		expect(exitCode).toBe(0);
	});
}

for (const suffix of ["", "-sumo"]) {
	test(`modules${suffix}: the wrappers can be loaded after the asm.js fallback`, async () => {
		const context = createContext({
			crypto: webcrypto,
			TextDecoder,
			setTimeout,
			WebAssembly: undefined,
		});
		const loadScript = (name: string) =>
			runInContext(
				readFileSync(`dist/modules${suffix}/${name}.js`, "utf8"),
				context,
			);
		context.window = context;
		loadScript(`libsodium${suffix}`);
		await context.libsodium.ready;
		loadScript("libsodium-wrappers");
		await context.sodium.ready;
		expect(
			context.sodium.crypto_generichash(16, "message", null, "hex"),
		).toHaveLength(32);
	});
}
