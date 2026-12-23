# BlogPO Racing v5

Отдельный браузерный прототип мобильной 2.5D-гонки «Лимонная бухта». Не является частью основного приложения BlogPO.

## Открыть на телефоне

**[Открыть BlogPO Racing v5 в браузере](https://baldcactus23.github.io/blogpo-racing-v5/)**

Игра опубликована из каталога `docs` через GitHub Pages и работает без установки.

## Локальный запуск

```bash
cd game
npm install
npm run dev
```

## Сборка и проверки

```bash
cd game
npm run build
npx vitest run src/game/simulation.test.ts
node scripts/verify-race.mjs
```

Готовая статическая сборка находится в `game/dist`; копия для GitHub Pages — в `docs`. Игра работает без серверной части.

Подробные результаты проверок и ограничения приведены в [REPORT.md](REPORT.md). Полный комплект Blender-моделей, masters и proof-рендеров передаётся отдельным art ZIP и не дублируется в этом lightweight-репозитории.
