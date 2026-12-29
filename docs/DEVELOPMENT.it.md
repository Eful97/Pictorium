# Pictorium — Sviluppo in locale

[← Torna al README](../README.it.md) · [🇬🇧 English](DEVELOPMENT.md)

## 🧪 Sviluppo in locale

L’applicazione richiede **Node.js 22.19.0 o successivo** e npm. Per usare la stessa versione principale della CI, scegli Node.js 24.15.0 o successivo della serie 24. Nella serie 22, i test DOM richiedono la versione 22.22.2 o successiva.

```bash
# 1. Clona il repository
git clone https://github.com/Eful97/Pictorium.git && cd Pictorium

# 2. Installa le dipendenze
npm ci

# 3. Avvia il server di sviluppo
npm run dev

# 4. Esegui i test unitari (Vitest)
npm test

# 5. Verifica completa (typecheck + lint + test + build isolata)
npm run verify
```
