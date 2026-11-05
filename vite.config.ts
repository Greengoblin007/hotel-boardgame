import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Solo en este ordenador: el servidor de desarrollo sirve cualquier archivo del proyecto
    // (código, .git, data/rooms.json con los identificadores de los jugadores), así que no
    // debe verse desde la red. Los móviles de casa entran por el servidor del juego (puerto
    // 3000), que solo sirve la web compilada.
    host: 'localhost',
    // En desarrollo, el WebSocket del modo online y /api van al servidor (npm run server).
    proxy: {
      '/ws': { target: `ws://localhost:${process.env.HOTEL_SERVER_PORT ?? 3000}`, ws: true },
      '/api': { target: `http://localhost:${process.env.HOTEL_SERVER_PORT ?? 3000}` },
    },
  },
});
