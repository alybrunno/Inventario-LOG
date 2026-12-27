/* ============================================================
   Inventário LOG — Firebase configuration
   ------------------------------------------------------------
   SUBSTITUA os valores abaixo pelas credenciais do SEU projeto
   Firebase. Pegue em: Firebase Console → Configurações do
   projeto → Seus apps → Config (SDK).
   ============================================================ */

const firebaseConfig = {
  apiKey: "AIzaSyDZNJGG-MscHKxK4EASUHUG1vOdE6MeE9M",
  authDomain: "inventario-log-epe01.firebaseapp.com",
  projectId: "inventario-log-epe01",
  storageBucket: "inventario-log-epe01.firebasestorage.app",
  messagingSenderId: "822476265468",
  appId: "1:822476265468:web:c1bb324d0a663edd0c8479",
  measurementId: "G-SD16LFZB67"
};

// Inicializa Firebase (SDK compat carregado no index.html)
firebase.initializeApp(firebaseConfig);

const auth = firebase.auth();
const db = firebase.firestore();
// Long polling forcado: o canal padrao trava no WebKit/iOS apos a 1a leitura (evidencia v1.0.1).
db.settings({ experimentalForceLongPolling: true, experimentalAutoDetectLongPolling: false, merge: true });

// Persistência local da sessão
auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {});

// Exposição global para os demais módulos
window.fb = { auth, db, firebase };
