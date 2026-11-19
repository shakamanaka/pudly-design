# Pudly Desktop Prototype

This development build exercises the Vue editor and its bundled Node backend in a native macOS window. It uses private JSON-line standard I/O, with no localhost server. It supports local project creation, edits, undo/redo, snapshots, reopening and native JSON export. Generation and Vue/Figma exports are outside the prototype.

Build with the root npm dependencies installed, an Xcode SDK and Rust 1.92 or newer. The build uses Tauri 2.12.6 and bundles a checksum-verified official Node.js 24.22.3 runtime. Node's [platform support table](https://github.com/nodejs/node/blob/v24.22.3/BUILDING.md#platform-list) sets the minimum macOS version to 13.5.

```sh
./desktop/build.sh aarch64-apple-darwin
rustup target add x86_64-apple-darwin
./desktop/build.sh x86_64-apple-darwin
```

Build one architecture at a time. Open the architecture's `Pudly Desktop Prototype.app` under `desktop/src-tauri/target/<target>/release/bundle/macos/`. The app artifact is ad hoc signed for local development. It does not require Node, npm, Rust, Xcode or a provider account at runtime. It saves local prototypes under its own Application Support identifier, `io.github.shakamanaka.pudly.prototype`. Closing the main window quits this prototype and stops its backend.

For local diagnostic timing, run the executable under `Contents/MacOS` with `PUDLY_PROTOTYPE_MEASURE=1`. The emitted milestones measure engine handshake and editor data delivery from entry into the native process. They do not measure a rendered frame or Launch Services overhead.

The prototype allows up to 45 seconds for the engine handshake, including first-launch translation under Rosetta. Commands then have a separate 10-second reply deadline. A failed engine startup does not send queued commands or restart the process automatically.

Pudly is MIT-licensed. The bundled Node distribution includes `Node-LICENSE.txt` with its license and bundled notices. The Tauri runtime and build tooling are MIT or Apache-2.0, rfd is MIT, and the Rust lockfile identifies the transitive packages.
