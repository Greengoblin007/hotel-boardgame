// Run Hotel permanently with pm2 (restarts if it crashes; `pm2 startup` makes it start on boot):
//   cp ecosystem.config.example.cjs ecosystem.config.cjs
//   npm run build && pm2 start ecosystem.config.cjs && pm2 save
// - hotel-server: the room server on port 3000, which also serves the built web (dist/).
// - hotel-tunnel: optional named Cloudflare Tunnel. Put the tunnel token in data/tunnel-token
//   (git-ignored). Delete this block if you use a reverse proxy instead.
module.exports = {
  apps: [
    {
      name: 'hotel-server',
      cwd: __dirname,
      script: 'node_modules/.bin/tsx',
      args: 'server/index.ts',
      interpreter: 'none',
      env: { PORT: '3000' },
      autorestart: true,
      restart_delay: 2000,
    },
    {
      name: 'hotel-tunnel',
      cwd: __dirname,
      script: 'cloudflared',
      args: `tunnel --no-autoupdate run --token-file ${__dirname}/data/tunnel-token`,
      interpreter: 'none',
      autorestart: true,
      restart_delay: 5000,
    },
  ],
};
