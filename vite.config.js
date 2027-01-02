import { cpSync } from "node:fs";
import { resolve } from "node:path";
import { defineConfig } from "vite";

const staticDirectories = [
    "3D",
    "Audio",
    "GIF",
    "Images",
    "Videos",
    "assets",
    "lara-croft-lara-croft-realistic-3d-model"
];

export default defineConfig({
    publicDir: false,
    plugins: [{
        name: "copy-game-assets",
        closeBundle() {
            for (const directory of staticDirectories) {
                cpSync(resolve(directory), resolve("dist", directory), { recursive: true });
            }
        }
    }],
    build: {
        rollupOptions: {
            input: {
                home: resolve("index.html"),
                intro: resolve("intro.html"),
                terrain: resolve("terrain.html"),
                level2: resolve("level - 2/index.html"),
                level3: resolve("level - 3/index.html"),
                level4: resolve("level - 4/index.html")
            }
        }
    }
});
