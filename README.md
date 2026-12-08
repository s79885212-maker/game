# OPENFW — RPG с рунной магией · Fluxenweb

Рабочий репозиторий игры. Сейчас: **раздел 0–2 плана** — подготовка и прототип системы магии.

- План, сроки, затраты: [docs/plan/plan-2026-12.pdf](docs/plan/plan-2026-12.pdf)
- Идеи и доработки: [docs/ideas.md](docs/ideas.md)
- Открытые вопросы магии: [docs/magic/open-questions.md](docs/magic/open-questions.md)
- Контекст для Claude Code: [CLAUDE.md](CLAUDE.md)

## Быстрый старт

Нужен Node.js 23.6+ (ставить пакеты не нужно).

```bash
npm test
npm run cast -- "FIRE-WOOD-BOLT-BURN-ENEMY"
npm run autocheck
```

Отчёт автопроверки появится в `reports/autocheck.md`.

## Веб-песочница рун (блок 2.6)

```bash
npm run sandbox      # http://localhost:5173
npm run build:web    # статическая сборка в dist/ — выложить на любой хостинг для плейтестеров
```

Сборка заклинаний из рун, 3D-сцена с манекенами на шести поверхностях (трава, лужа, железо,
песок, масло, кристаллы). Поверхности реагируют на метки заклинания по той же таблице
`data/reactions.json`. Есть цепная молния между проводящими манекенами, побочные эффекты,
ссылки на заклинания (`#FIRE-WOOD-BOLT-BURN-ENEMY`) и журнал кастов с выгрузкой в CSV для
метрик плейтеста. Таблицы `data/*.json` читаются заново при каждом обновлении страницы.

## Что есть в ядре магии

| Блок плана | Где |
|---|---|
| 2.1 Таблицы рун в JSON | `data/runes.json`, `data/reactions.json`, `data/backfires.json`, `data/rules.json` |
| 2.2 Разбор цепочки | `src/magic/parser.ts` |
| 2.3 Бюджет энергии, мастерство снижает цену | `src/magic/spell.ts` → `runeCost` |
| 2.4 Метки и реакции | `src/magic/spell.ts` → `findReactions` |
| 2.5 Плохие заклинания → побочный эффект | `data/backfires.json` + `cast` |
| 2.7 Автопроверка (~1,8 млн комбинаций с усилителями и условиями) | `tools/autocheck.ts` |
| Усилители и условия, время каста | `data/runes.json` → `amplifiers`, `conditions`; `resolveCondition` |

Руны в `data/` — черновые заглушки. Замените на свои из дизайн-документа магии.
