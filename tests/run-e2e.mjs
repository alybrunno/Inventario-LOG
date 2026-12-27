// Roda tests/e2e-emulator.cjs dentro dos emuladores Auth+Firestore (local, projeto demo).
// Uso: node tests/run-e2e.mjs [dist|.] [chromium|webkit]
// Variáveis: PLAYWRIGHT_PATH (caminho do módulo playwright), CHROME_PATH (opcional).
import { spawnSync } from 'node:child_process';

const pasta = process.argv[2] || 'dist';
const engine = process.argv[3] || 'chromium';
const cmd = `npx --yes firebase-tools@latest emulators:exec --only auth,firestore --project demo-inventariolog "node tests/e2e-emulator.cjs ${pasta} ${engine}"`;
process.exit(spawnSync(cmd, { stdio: 'inherit', shell: true }).status ?? 1);
