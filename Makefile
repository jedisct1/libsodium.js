
OUT_DIR=./dist
BUILD_DIR=./build
BROWSERS_TEST_DIR=./browsers-test
MODULES_DIR=$(OUT_DIR)/modules
MODULES_SUMO_DIR=$(OUT_DIR)/modules-sumo
MODULES_ESM_DIR=$(OUT_DIR)/modules-esm
MODULES_SUMO_ESM_DIR=$(OUT_DIR)/modules-sumo-esm
BROWSERS_DIR=$(OUT_DIR)/browsers
BROWSERS_SUMO_DIR=$(OUT_DIR)/browsers-sumo
LIBSODIUM_DIR=./libsodium
LIBSODIUM_JS_DIR=$(LIBSODIUM_DIR)/libsodium-js
LIBSODIUM_JS_SUMO_DIR=$(LIBSODIUM_DIR)/libsodium-js-sumo
LIBSODIUM_ESM_FILE=$(LIBSODIUM_JS_DIR)/lib/libsodium.esm.mjs
LIBSODIUM_SUMO_ESM_FILE=$(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.esm.mjs

TERSIFY = bun run terser --mangle --compress drop_console=true,passes=3 --
TERSIFY_ESM = bun run terser --mangle --compress drop_console=true,passes=3 --module --
BUN := bun
BUN_INSTALL_TARGET = bun-install
WRAPPER_SYMBOLS := $(wildcard wrapper/symbols/*.json)
WRAPPER_MACROS := $(wildcard wrapper/macros/*.js)
WRAPPER_SHARED_INPUTS := wrapper/constants.json wrapper/shared-types.ts wrapper/types.ts $(WRAPPER_SYMBOLS)
WRAPPER_BUILD_INPUTS := $(WRAPPER_SHARED_INPUTS) $(WRAPPER_MACROS)
DOC_BUILD_INPUTS := $(WRAPPER_SHARED_INPUTS)
TYPES_BUILD_INPUTS := $(WRAPPER_SHARED_INPUTS)

# version.h is rewritten every time libsodium is configured, so it can't be a dependency.
LIBSODIUM_SOURCES := $(shell find $(LIBSODIUM_DIR)/src -type f \( -name '*.[chS]' -o -name '*.am' -o -name '*.h.in' \) ! -name version.h 2>/dev/null)
LIBSODIUM_BUILD_INPUTS := $(LIBSODIUM_DIR)/configure $(LIBSODIUM_DIR)/dist-build/emscripten.sh $(LIBSODIUM_SOURCES)
LIBSODIUM_TEST_INPUTS := $(wildcard $(addprefix $(LIBSODIUM_DIR)/test/default/,*.c *.h *.exp *.am *.tpl *.inc))

# libsodium builds reconfigure the in-tree source and must not run concurrently.
LIBSODIUM_SERIAL_TARGETS = \
	$(LIBSODIUM_JS_DIR)/lib/libsodium.js \
	$(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.js \
	$(LIBSODIUM_ESM_FILE) \
	$(LIBSODIUM_SUMO_ESM_FILE) \
	$(LIBSODIUM_DIR)/test/default/browser/sodium_core.html

.NOTPARALLEL: $(LIBSODIUM_SERIAL_TARGETS)

all: pack browsers-tests
	@echo
	@echo Standard distribution
	@echo =====================
	@ls -l $(MODULES_DIR)/
	@echo
	@echo Sumo distribution
	@echo =================
	@ls -l $(MODULES_SUMO_DIR)/


standard: $(MODULES_DIR)/libsodium.js $(MODULES_DIR)/libsodium-wrappers.js $(MODULES_ESM_DIR)/libsodium.mjs $(MODULES_ESM_DIR)/libsodium-wrappers.mjs $(BROWSERS_DIR)/sodium.js API.md
	@echo + Building standard distribution

sumo: $(MODULES_SUMO_DIR)/libsodium-sumo.js $(MODULES_SUMO_DIR)/libsodium-wrappers.js $(MODULES_SUMO_ESM_DIR)/libsodium-sumo.mjs $(MODULES_SUMO_ESM_DIR)/libsodium-wrappers.mjs $(BROWSERS_SUMO_DIR)/sodium.js API_sumo.md
	@echo + Building sumo distribution

tests: browsers-tests

browsers-tests: $(LIBSODIUM_DIR)/test/default/browser/sodium_core.html
	@echo + Building web browsers tests

targets: standard sumo

typescript-defs: $(MODULES_DIR)/libsodium-wrappers.d.ts $(MODULES_SUMO_DIR)/libsodium-wrappers.d.ts $(MODULES_ESM_DIR)/libsodium-wrappers.d.ts $(MODULES_SUMO_ESM_DIR)/libsodium-wrappers.d.ts
	@echo + Generated TypeScript definitions

$(MODULES_DIR)/libsodium-wrappers.d.ts: $(MODULES_DIR)/libsodium-wrappers.js $(TYPES_BUILD_INPUTS) wrapper/build-typescript-defs.ts
	@echo +++ Generating TypeScript definitions for standard distribution
	$(BUN) wrapper/build-typescript-defs.ts

$(MODULES_SUMO_DIR)/libsodium-wrappers.d.ts: $(MODULES_SUMO_DIR)/libsodium-wrappers.js $(TYPES_BUILD_INPUTS) wrapper/build-typescript-defs.ts
	@echo +++ Generating TypeScript definitions for sumo distribution
	$(BUN) wrapper/build-typescript-defs.ts --sumo

$(MODULES_ESM_DIR)/libsodium-wrappers.d.ts: $(MODULES_DIR)/libsodium-wrappers.d.ts
	@echo +++ Copying TypeScript definitions to ESM directory
	cp $(MODULES_DIR)/libsodium-wrappers.d.ts $(MODULES_ESM_DIR)/libsodium-wrappers.d.ts

$(MODULES_SUMO_ESM_DIR)/libsodium-wrappers.d.ts: $(MODULES_SUMO_DIR)/libsodium-wrappers.d.ts
	@echo +++ Copying TypeScript definitions to ESM sumo directory
	cp $(MODULES_SUMO_DIR)/libsodium-wrappers.d.ts $(MODULES_SUMO_ESM_DIR)/libsodium-wrappers.d.ts

pack: targets typescript-defs
	@echo + Packing

$(BUN_INSTALL_TARGET):
	@-$(BUN) install

# Unminified files are kept in $(BUILD_DIR), so that nothing gets minified twice.
$(OUT_DIR)/%.js: $(BUILD_DIR)/%.js package.json Makefile | $(BUN_INSTALL_TARGET)
	@echo "Packing [$@]"
	@mkdir -p $(@D)
	$(TERSIFY) $< > $@.tmp && mv -f $@.tmp $@

$(OUT_DIR)/%.mjs: $(BUILD_DIR)/%.mjs package.json Makefile | $(BUN_INSTALL_TARGET)
	@echo "Packing ESM [$@]"
	@mkdir -p $(@D)
	$(TERSIFY_ESM) $< > $@.tmp && mv -f $@.tmp $@

$(BUILD_DIR)/modules/libsodium-wrappers.js: $(WRAPPER_BUILD_INPUTS) wrapper/build-wrappers.ts wrapper/wrap-template.js
	@echo +++ Building standard/libsodium-wrappers.js
	mkdir -p $(@D)
	$(BUN) wrapper/build-wrappers.ts libsodium $(BUILD_DIR)/modules/libsodium-wrappers.js

$(BUILD_DIR)/modules-esm/libsodium-wrappers.mjs: $(WRAPPER_BUILD_INPUTS) wrapper/build-wrappers.ts wrapper/wrap-template.js wrapper/wrap-esm-template.js
	@echo +++ Building standard/libsodium-wrappers.mjs
	mkdir -p $(@D)
	$(BUN) wrapper/build-wrappers.ts libsodium /dev/null $(BUILD_DIR)/modules-esm/libsodium-wrappers.mjs

$(BUILD_DIR)/modules-sumo/libsodium-wrappers.js: $(WRAPPER_BUILD_INPUTS) wrapper/build-wrappers.ts wrapper/wrap-template.js
	@echo +++ Building sumo/libsodium-wrappers.js
	mkdir -p $(@D)
	$(BUN) wrapper/build-wrappers.ts libsodium-sumo $(BUILD_DIR)/modules-sumo/libsodium-wrappers.js

$(BUILD_DIR)/modules-sumo-esm/libsodium-wrappers.mjs: $(WRAPPER_BUILD_INPUTS) wrapper/build-wrappers.ts wrapper/wrap-esm-template.js wrapper/wrap-template.js
	@echo +++ Building sumo/libsodium-wrappers.mjs
	mkdir -p $(@D)
	$(BUN) wrapper/build-wrappers.ts libsodium-sumo /dev/null $(BUILD_DIR)/modules-sumo-esm/libsodium-wrappers.mjs

API.md: $(DOC_BUILD_INPUTS) wrapper/build-doc.ts
	@echo +++ Generating API.md
	$(BUN) wrapper/build-doc.ts

API_sumo.md: $(DOC_BUILD_INPUTS) wrapper/build-doc.ts
	@echo +++ Generating API_sumo.md
	$(BUN) wrapper/build-doc.ts --sumo

$(BUILD_DIR)/modules/libsodium.js: wrapper/libsodium-pre.js wrapper/libsodium-post.js $(LIBSODIUM_JS_DIR)/lib/libsodium.js
	@echo +++ Building standard/libsodium
	mkdir -p $(@D)
	cat wrapper/libsodium-pre.js $(LIBSODIUM_JS_DIR)/lib/libsodium.js wrapper/libsodium-post.js > $(BUILD_DIR)/modules/libsodium.js

# The asm.js fallback deletes everything from the core object, so the wrappers need their own.
$(BUILD_DIR)/browsers/sodium.js: $(BUILD_DIR)/modules/libsodium.js $(BUILD_DIR)/modules/libsodium-wrappers.js
	@echo +++ Building browsers/sodium.js
	mkdir -p $(@D)
	cat $(BUILD_DIR)/modules/libsodium.js $(BUILD_DIR)/modules/libsodium-wrappers.js | \
		sed 's/exports, *require("libsodium")/module.exports = {}, exports/' > $(BUILD_DIR)/browsers/sodium.js

$(LIBSODIUM_ESM_FILE): $(LIBSODIUM_JS_DIR)/lib/libsodium.js
	@if [ ! -f $@ ] || [ $< -nt $@ ]; then \
		echo "+++ Rebuilding standard ESM"; \
		cd $(LIBSODIUM_DIR) && env CPPFLAGS="-DFAVOR_PERFORMANCE" ./dist-build/emscripten.sh --standard; \
	fi

$(BUILD_DIR)/modules-esm/libsodium.mjs: $(LIBSODIUM_ESM_FILE)
	@echo +++ Building standard/libsodium.mjs
	mkdir -p $(@D)
	cp $(LIBSODIUM_ESM_FILE) $(BUILD_DIR)/modules-esm/libsodium.mjs

$(BUILD_DIR)/modules-sumo/libsodium-sumo.js: wrapper/libsodium-pre.js wrapper/libsodium-post.js $(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.js
	@echo +++ Building sumo/libsodium
	mkdir -p $(@D)
	cat wrapper/libsodium-pre.js $(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.js wrapper/libsodium-post.js > $(BUILD_DIR)/modules-sumo/libsodium-sumo.js

$(BUILD_DIR)/browsers-sumo/sodium.js: $(BUILD_DIR)/modules-sumo/libsodium-sumo.js $(BUILD_DIR)/modules-sumo/libsodium-wrappers.js
	@echo +++ Building browsers-sumo/sodium.js
	mkdir -p $(@D)
	cat $(BUILD_DIR)/modules-sumo/libsodium-sumo.js $(BUILD_DIR)/modules-sumo/libsodium-wrappers.js | \
		sed 's/exports, *require("libsodium-sumo")/module.exports = {}, exports/' > $(BUILD_DIR)/browsers-sumo/sodium.js

$(LIBSODIUM_SUMO_ESM_FILE): $(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.js
	@if [ ! -f $@ ] || [ $< -nt $@ ]; then \
		echo "+++ Rebuilding sumo ESM"; \
		cd $(LIBSODIUM_DIR) && env CPPFLAGS="-DFAVOR_PERFORMANCE" ./dist-build/emscripten.sh --sumo; \
	fi

$(BUILD_DIR)/modules-sumo-esm/libsodium-sumo.mjs: $(LIBSODIUM_SUMO_ESM_FILE)
	@echo +++ Building sumo/libsodium-sumo.mjs
	mkdir -p $(@D)
	cp $(LIBSODIUM_SUMO_ESM_FILE) $(BUILD_DIR)/modules-sumo-esm/libsodium-sumo.mjs

$(LIBSODIUM_DIR)/test/default/browser/sodium_core.html: $(LIBSODIUM_BUILD_INPUTS) $(LIBSODIUM_TEST_INPUTS)
	cd $(LIBSODIUM_DIR) && env CPPFLAGS="-DFAVOR_PERFORMANCE" ./dist-build/emscripten.sh --browser-tests
	rm -f $(LIBSODIUM_DIR)/test/default/browser/*.asm.html $(LIBSODIUM_DIR)/test/default/browser/*.asm.js
	rm -fr $(BROWSERS_TEST_DIR) && cp -R $(LIBSODIUM_DIR)/test/default/browser $(BROWSERS_TEST_DIR)

$(LIBSODIUM_JS_DIR)/lib/libsodium.js: $(LIBSODIUM_BUILD_INPUTS)
	cd $(LIBSODIUM_DIR) && env CPPFLAGS="-DFAVOR_PERFORMANCE" ./dist-build/emscripten.sh --standard

$(LIBSODIUM_JS_SUMO_DIR)/lib/libsodium.js: $(LIBSODIUM_BUILD_INPUTS)
	cd $(LIBSODIUM_DIR) && env CPPFLAGS="-DFAVOR_PERFORMANCE" ./dist-build/emscripten.sh --sumo

$(LIBSODIUM_DIR)/configure: $(LIBSODIUM_DIR)/configure.ac
	cd $(LIBSODIUM_DIR) && ./autogen.sh

$(LIBSODIUM_DIR)/configure.ac: .gitmodules
	git submodule update --init --recursive



clean:
	rm -f $(LIBSODIUM_DIR)/js.done $(LIBSODIUM_DIR)/js-sumo.done $(LIBSODIUM_DIR)/browser-js.done
	rm -rf $(BROWSERS_TEST_DIR)
	rm -fr $(LIBSODIUM_DIR)/test/default/browser
	rm -rf $(LIBSODIUM_JS_DIR)
	rm -rf $(LIBSODIUM_JS_SUMO_DIR)
	rm -rf $(OUT_DIR) $(BUILD_DIR)
	rm -rf $(MODULES_ESM_DIR) $(MODULES_SUMO_ESM_DIR)
	-cd $(LIBSODIUM_DIR) && test -f Makefile && make distclean || true

distclean: clean

rewrap:
	rm -fr $(OUT_DIR) $(BUILD_DIR)
	$(MAKE)

.PHONY: benchmark $(BUN_INSTALL_TARGET)
benchmark:
	$(BUN) benchmark/index.ts
