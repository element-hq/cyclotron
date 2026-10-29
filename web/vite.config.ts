import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5180,
        // Dev: the tap serves the stream and the client bundles.
        proxy: { "/events": "http://localhost:8580", "/info": "http://localhost:8580", "/reset": "http://localhost:8580", "/wipe": "http://localhost:8580", "/partition": "http://localhost:8580", "/clients": "http://localhost:8580" },
    },
});
