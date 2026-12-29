# Pictorium — Local development

[← Back to README](../README.md) · [🇮🇹 Italiano](DEVELOPMENT.it.md)

## 🧪 Local development

The application requires **Node.js 22.19.0 or later** and npm. Use Node.js 24.15.0 or later on the Node 24 line to match CI. On the Node 22 line, the DOM test suite requires 22.22.2 or later.

```bash
# 1. Clone the repository
git clone https://github.com/Eful97/Pictorium.git && cd Pictorium

# 2. Install dependencies
npm ci

# 3. Start the development server
npm run dev

# 4. Run the unit test suite (Vitest)
npm test

# 5. Full verification (typecheck + lint + tests + isolated build)
npm run verify
```
