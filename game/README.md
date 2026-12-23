# BlogPO Racing v5 — автономный прототип

Отдельная браузерная 2.5D-гонка: TypeScript, React и Canvas 2D. Интеграция с BlogPO не требуется.

## Запуск для разработки

Выполняйте команды из папки `game`:

```bash
npm install
npm run dev
```

Vite покажет локальный адрес в терминале. Управление: относительное перетаскивание пальцем или мышью; клавиши `A`/`D` и стрелки; `1`/`2`/`3` для выбора подарка; `Esc` для паузы.

## Сборка и автономная раздача

```bash
npm run build
```

Готовая сборка уже находится в `dist` и не требует исходников Blender или серверной части. Раздавайте `dist` как статические файлы по HTTP, например:

```bash
npx serve dist
```

Открытие `dist/index.html` через `file://` не поддерживается из-за ES-модулей.

## Проверки

```bash
npx vitest run src/game/simulation.test.ts
npm run build
node scripts/verify-race.mjs
```

Для браузерной проверки нужен Playwright Chromium. Если он ещё не установлен:

```bash
npx playwright install chromium
```

`verify-race.mjs` проверяет готовый `dist`, поэтому перед ним нужна сборка. Скрипт заново создаёт `verification-shots` и обновляет `verification-report.json`. Сохранённые финальные кадры и копия журнала находятся в `verification`.

Подробные результаты и ограничения приведены в корневом `REPORT.md` архива.
