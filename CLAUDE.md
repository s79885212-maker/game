# OPENFW — RPG с рунной магией (Fluxenweb)

Студия Fluxenweb (веб-разработка) делает RPG с открытым миром, где главная фишка — система
магии: игрок собирает заклинания из рун. Сейчас идёт путь до **вертикального среза и питча
(сентябрь 2027)**. Полный план: `docs/plan/plan-2026-12.pdf`. Идеи и доработки: `docs/ideas.md`.

**С 12 дек 2026 магия переделана** по замыслу автора — `docs/magic/vision.md` (ступени-рецепт, свойства мира,
стабильность, мастерство), затем оружие (О1–О4) и рост (К1–К2) — сделаны 12 дек; расы (К3) — после питча. План по этапам — `docs/plan/magic-rework.md`: М0–М9 сделаны,
старое ядро рун (`src/magic/`, `runes.json`, `backfires.json`, `rules.json`, `paper.json`) удалено 12 дек (М9).
Магия — `src/spell/`, её данные — `data/magic/`; как устроено заклинание — раздел «Заклинание» в конце.

## Главные правила проекта

- **Открытый мир — после финансирования.** До питча делаем одну область. Не предлагай фичи
  «на весь мир», если задача не просит.
- **Ворота.** Не переходим к следующему разделу плана, пока не выполнено условие ворот
  (17 янв — бумажный тест; 11 апр — песочница интересна 30 минут без арта; 29 авг — срез).
- **Все числа — в `data/*.json`.** Геймдизайнер меняет баланс без программиста. В коде нет
  захардкоженных блоков, цен и реакций — только правила их обработки.
- **Реакции на метках, а не на материалах.** Новый материал = одна строка с метками.
- **Плохое заклинание ≠ ошибка.** Любая запись даёт результат; странная — понятная странность
  (`run.oddities`) и ниже стабильность, а неустойчивое — сбой из `data/magic/stability.json`. Ядро не бросает
  исключения на пользовательский ввод.
- **Визуал собирается из параметров** (`SceneCast.visual`, `data/magic/visual.json`): вещество или энергия →
  цвет, след → фигура, явление → движение, стабильность → дрожь. Никаких эффектов «под конкретное заклинание».
- **Код от Claude должен понимать человек.** Маленькие модули, комментарии на русском,
  каждое изменение — через ветку и ревью.

## Структура

- `data/` — данные (JSON): `magic/` — магия (ниже), `tags.json` — метки и их названия, `reactions.json` — реакции
  меток (жар + горючее → возгорание), `weapons.json` — оружие, виды оружия с приёмами (`kinds`) и мастерство оружия
  (`mastery`), остальное — мир и бой.
- `src/spell/` — магия на TypeScript, без зависимостей и без привязки к движку (Node API — только в `load.ts` и `index.ts`):
  `types.ts`, `book.ts` — проверка данных, `parse.ts` — разбор в шаги-рецепт, `run.ts` — выполнение по шагам:
  свойства ступенями −2…+2, ответы веществ по порогам, смеси, окружение; `cast.ts` — цена, сила, стабильность,
  сбой по seed, условие-ставка, время каста, штраф готового заклинания; `mastery.ts` — мастерство по отпечатку
  (блоки без маны), опыт за правильную тренировку, ржавчина от спама до порога, уровень мага (запас, контроль),
  талант, `castAsMage`; `world.ts` — заклинание в мире долины: метки вещей (реагируют с местом по `reactions.json`),
  что вещество само ставит на место, форма следа, урон цели от свойств вещества, состояния цели, время жизни
  созданного; `scene.ts` — перевод для сцены песочницы (цвет, фигура, движение, сбой, признаки нестабильности);
  `summon.ts` — призыв: существо из свойств оживлённого вещества (здоровье, удар, скорость, метки; `world.json → summon`)
  и двойник-иллюзия (`world.json → illusion`); `enchant.ts` — зачарование оружия (направление «На оружие», `enchantMove`); `gear.ts` — руки и предметы мага
  (`gearFor`: двуручное без посоха/жезла — штраф стабильности, предметы — стабильность, контроль, мана, склонность к аспекту);
  `inner.ts` — мана воина в ударе (`empowerMove`: удар и эффекты оружия сильнее за ману); `growth.ts` — стиль из практики
  (`learnBoost`: свой стиль быстрее, всему сразу медленнее, × талант), тело (выносливость) и общий уровень героя;
  `learning.ts` — получение блоков: старт, учёба у NPC и находки у точек `area.json`, подсмотреть у врага-мага,
  открыть опытами; готовые заклинания со штрафом и «блоками на вырост»; `weapon.ts` — реакции меток, удар оружием, виды оружия и готовые приёмы (`useMove`);
  `weapon-mastery.ts` — мастерство по виду оружия (бой учит больше полигона, воздух — ноль, разные задачи — больше, без ржавчины);
  `caster.ts` — запас маны в бою (и перезарядка форм, если появятся); `kit.ts` — `MagicKit`: всё вместе для мира
  (каст для сцены, след для головоломок, заклинание врага `forEnemy`, оружие, запас) — одно на песочницу, `walk` и тесты;
  `load.ts` — чтение с диска (`loadMagicKit`), `browser.ts` — вход для браузера (`fetchMagic`).
- `data/magic/` — `blocks.json` (новые блоки только в конец), `materials.json` (свойства, вещества и их ответы, аспекты
  энергий, смеси — новое вещество = одна запись), `rules.json`, `stability.json` (штрафы и виды сбоев), `fiction.json` (каталог способностей из вымысла
  и пробелов — мера свободы магии, проверяется `tests/spell-fiction.test.ts`), `mastery.json`
  (мастерство, уровень мага, запас маны и его рост), `items.json` (предметы мага: посох, жезл, кольца — этап О3), `world.json` (как заклинание действует в мире), `visual.json` (вид в
  песочнице, клавиши слотов), `learning.json` (откуда берутся блоки и готовые заклинания), `paper.json` (только то, что
  есть лишь на бумаге).
- `src/world/` — мир без привязки к движку и без Node API (кроме `load.ts`): `area.ts` (схема области: типы,
  геометрия, `validateArea`), `terrain.ts` (генератор рельефа: высоты, вода, поверхности; `heightAt`, `tagsAt`,
  `maxPathSlope`), `edges.ts` (быстрая геометрия рельефа: ближайшее ребро, контур по строкам, зоны по клеткам — только отсев,
  карта обязана совпадать до бита, `tests/edges.test.ts`), `props.ts` (объекты: россыпь по поверхностям + объекты на точках и `placed`; `placeProps`,
  `validateProps`, `solidAt` для столкновений и попаданий), `walk.ts` (правило шага `makeWalker` — одно на песочницу
  и проверку: край, стволы, брод, крутизна склона, прыжок на уступ, лазание у метки `climbable`; поиск путей по сетке,
  ловушки), `routes.ts` (`checkRoutes`:
  досягаемость точек, квесты по шагам, обход головоломок на тропах), `effects.ts` (магия меняет мир:
  состояния клеток земли и объектов из реакций — горит, лёд, корни; распространение пятном, всё временно;
  `WalkOverlay` для ходьбы), `puzzles.ts` (`checkPuzzles`: кастует заклинания решений в головоломку с `passage`
  и ищет путь), `combat.ts` (бой: связывает героя, врагов и магию мира; `validateCombat`), `enemies.ts` (лагеря
  и ИИ врагов: замечают, бегут (упёрлись — ищут дорогу: `path.ts`, числа — `combat.json → ai.path`), замах, удар или каст той же магией, бросают погоню, оживают), `hero.ts` (здоровье,
  смерть, возрождение у последней значимой точки), `allies.ts` (призванные существа: держатся у мага, бьют ближайшую цель, живут `lasts` с; враги бьют их как приманку —
  `HeroView.decoys`), `defense.ts` (выносливость — «мана воина», рывок, блок, парирование,
  броня; удар по герою проходит через `resolveHit`), `status.ts` (как складываются временные состояния),
  `noise.ts` (детерминированный шум), `load.ts` (чтение `data/*.json`, только Node).
- `data/combat.json` — бой: герой (здоровье, точки возрождения), смысл состояний (скорость, оглушение, урон
  в секунду, щит), виды врагов (метки, скорость, удар, заклинания мага, среда обитания, фигуры) и лагеря на
  точках области. Заклинания врагов-магов — записи новой магии. Урон от места — `effects.json → harm`; запас маны —
  `magic/mastery.json → mage.pool`; что заклинание делает с целью — `magic/world.json → applies`.
- `data/warrior.json` — выносливость и защита героя (этап О1): запас и рост, рывок, блок (доля урона — `guard` у оружия
  в `weapons.json`, там же `stamina` за удар), окно парирования, физические метки, броня, клавиши песочницы (C, X, B, M).
  У брони `props` — свойства ступенями, как у веществ: из них метки, и броня реагирует на заклинания врагов (металл проводит
  ток и греется, этап О3). `inner` — `strikeLook` — вид удара (взмах клинка и стрела: песочница и Unity берут одни числа). усиление воина (этап О4): по кнопке, тратит ману каждую секунду; пока горит — быстрее,
  лечится, выносливость растёт быстрее, удары и эффекты оружия сильнее.
- `data/growth.json` — классы и рост (этапы К1–К2): стили (из чего очки, свой стиль, «всему сразу»), тело (опыт от оружия
  и защиты, выносливость за уровень), пороги общего уровня героя. Талант — `magic/mastery.json → talent`.
- `data/effects.json` — как магия меняет мир: формы следа (`magic/world.json → geometry`), состояния (из какой реакции,
  какие метки добавляют/снимают, длительность, что дальше, распространение, держит ли над водой, цвет).
  У видов в `props.json` — `becomes` (во что превращается в состоянии) и `hp`.
- `data/terrain.json` — параметры генератора: разрешение 1025 (шаг 2 м), seed, шум, ширина переходов, обрывы, тропы, берега;
  правила шага героя: уклон, брод, `jump` (уступ, падение), `climb` (метка лазания, близость, скорость).
- `data/props.json` — объекты-заглушки: виды (фигуры, метки, радиус ствола), россыпь по поверхностям
  (клетка + вероятности), где россыпи нет, бюджет. Новый вид дерева = одна запись с фигурами и метками.
  `model` у вида — 3D-модель из `art/models/` (`.fbx`/`.obj`, Git LFS) вместо фигур в Unity: подгоняется под
  высоту фигур; фигуры остаются как запасной вид. `webModel` — `.glb` для веб-песочницы (`web/prop-models.js`
  ставит её по тем же правилам). `modelFit: "origin"` — модель как сделана, в метрах (дома: фундамент в земле);
  `webLods` — уровни подробности песочницы (дальше `from` м — другая `.glb`), каждый уровень — свой `InstancedMesh`.
  Описание — `art/models/README.md`. `modelSet` (+ `modelVariants`, `modelLods`) — набор моделей природы
  `art/models/nature/` с вариантами и уровнями подробности (вариант экземпляра — `propVariant` по месту).
- `art/models/buildings/landmarks/` — большие постройки Рунгарда: `temple`, `town_hall`, `guild_hall`, `barracks`, `castle_keep`,
  `city_wall`, `wall_tower`, `city_gate`, `stone_bridge` (свой генератор `source/run.py`, свой атлас, LOD0/1/2). Правила стыковки
  и пересборка — `README.md` в этой папке, проверка — `tests/landmarks.test.ts`.
- `data/paths.json` — тропинки-ленты вдоль грунтовых дорог (`src/world/paths.ts`: края, колеи, цвета),
  `data/clutter.json` — мелочь под ногами вокруг камеры (`src/world/clutter.ts`); песочница — `web/valley-nature.js`,
  Unity — `Core/World/Clutter.cs` (то же правило) и `Runtime/ClutterField.cs`;
  Unity — `build/terrain/paths.json` → `Editor/PathBuilder.cs`. Описание — `docs/world/nature.md`, проверка — `tests/nature.test.ts`.
- `data/ground.json` — земля вблизи: 10 рисунков (`src/world/ground-drawings.ts`, новый — только в конец списка), дороги, склоны; формулы
  `src/world/ground-shade.ts` — те же в `web/ground-material.js` и `Shaders/OpenFWGround.hlsl` (менять вместе). Проверка — `tests/ground.test.ts`.
- `art/models/buildings/` — модульный набор зданий (Blender-генератор в `source/`, 82 детали + их LOD1, атлас
  `textures/town_atlas.png`): 5 домов-примеров одной сеткой с LOD0/LOD1/LOD2 (`houses/lod/`) стоят в долине как виды
  `cottage`, `tavern`, `smithy`, `manor`, `farmhouse`; `houses/houses.json` — те же дома списком деталей (для сборки
  из данных — `docs/art/building-kit.md`). Описание и замеры — `art/models/buildings/README.md`, проверка — `tests/buildings.test.ts`.
- `art/models/buildings/town/` — дома Рунгарда: `townhouse_a/b/c`, `poor_house`, `corner_house`, `shop_house`, `workshop`,
  `warehouse` по 3–4 фасада, у каждого свои LOD0/1/2. Код — `buildings/source/town_*.py` (Blender как модуль), подключение —
  `modelSet` + `modelFar: "own"`, описание — `art/models/buildings/TOWN.md`, проверка — `tests/buildings.test.ts`.
- `data/models.json` — рецепты простых моделей окружения, которые строит код (`npm run models` → `art/models/`
  `.glb` + `.obj`/`.mtl`): бочка, фонарь, плитка дорожки, скамейка, манекен (и манекен в T-позе со скелетом);
  раздел `nature` — природа (форма — `tools/models/nature.ts`, `organic.ts`; витрина — `npm run models:sheet`,
  снимки вблизи — `npm run shots:nature`, растр без браузера — `tools/render/raster.ts`). Листва в стиле Genshin:
  атлас `tools/models/textures.ts` → `art/models/nature/textures/foliage.png`, кроны из карточек `tools/models/foliage.ts`;
  в Unity природа читается своим разбором OBJ (`Runtime/Core/World/ObjModel.cs`, `Editor/NatureMeshes.cs`, шейдер `ToonNature`).
  Числа и цвета палитры — в рецепте, форма деталей — `tools/models/recipes.ts`; ядро сетки — `tools/models/mesh.ts`,
  запись файлов — `tools/models/export.ts`.
- `art/models/items/` (сундук, костёр, палатка, колодец, прилавок, телега, плетень, стог) и `art/models/weapons/` (оружие, поле `mesh`
  в `data/weapons.json`) — модели из кода на Python: `items/source/run.py`, описание — `art/models/items/README.md`, проверка —
  `tests/items.test.ts`. В руку мага оружие ставит `web/weapon-models.js` + `web/equipment.js`; в Unity руки пока нет.
- `data/look.json` — вид мира в Unity в духе Genshin (cel-shading): ступенька света и цветная тень, солнце,
  земля «кистью» и скала на склонах, трава с ветром, вода, дальние горы, небо с облаками и дымка; тени, SSAO и
  постобработка, HDR и огни (`post`, `lights`; `Editor/GraphicsSetup.cs`). Проверка — `src/world/look.ts`,
  выгрузка — `build/terrain/look.json`, шейдеры — `engine/unity/.../Shaders/`. Стиль — `docs/art/style-guide.md`.
- `data/daycycle.json` — смена дня и ночи: `dayMinutes` (минут на сутки), `nightBrightness`, фазы, путь солнца и луны, огни. Правила — `src/world/daycycle.ts`
  (общие часы: по ним свет, небо, вода, звери), песочница — `web/valley-daylight.js`, `valley-sky.js`, Unity — `Core/World/DayCycle.cs`, `Runtime/DayNight.cs`.
  Ясный день берётся из `look.json` и не меняется. Описание — `docs/world/day-night.md`, проверка — `tests/daycycle.test.ts`.
- Вода — `docs/art/water.md`: формулы в одном файле `Shaders/WaterMath.hlsl` (его читают и Unity, и `web/valley-water.js`), карта течения и берега —
  `src/world/water-look.ts` (в Unity — `waterflow.rgba8`), числа — `look.json → water`, нагрузка песочницы — `render.json → water`. Проверка — `tests/water-look.test.ts`.
- `data/summons.json` — вид призванных существ в Unity: вещество → модель (`art/models/summons/`, из архива художника через `npm run summons`),
  поверхности (`body`, `flame`, `glass`), свет, частицы, LOD, запасные фигуры. Проверка — `src/world/summon-look.ts`; ядро — `Core/World/SummonLook.cs`,
  `SummonPose.cs` (клипы), `GlbInfo.cs` (сила свечения: glTFast её не читает); бегущие руны, покачивание листвы и до трёх огоньков (древень) — тоже числа `surfaces` и `lights`; Unity — `Editor/SummonBuilder.cs`, `Game/AllyViews.cs`, `SummonFigure.cs`,
  шейдеры `Summon*`. Описание и «проверить на Mac» — `docs/art/summons.md`.
- `art/models/ruins/` — руины, водопад и мельница: `shrine`, `gate`, `column`, `crystal`, `seal`, `ore_door`, `ore_door_open`,
  `waterfall`, `windmill` (генератор `source/run.py`, свой атлас, LOD0/1/2). Светящиеся грани и бегущая вода — особые материалы:
  `web/prop-models.js`, `flowMaterial`, `Editor/ModelMaterials.cs`. Описание — `README.md` там же, проверка — `tests/ruins.test.ts`.
- `data/render.json` — качество картинки песочницы: предел pixel ratio, туман и дальность, тени, уровни
  подробности земли и воды, дальность объектов, упрощения для браузера без видеокарты. Дальность объектов,
  высота отбрасывающих тень и шаг воды уходят и в выгрузку для Unity.
- `data/area.json` — схема области среза 2048×2048 м (старая долина 400×400 м — её часть): поверхности с метками, зоны с высотами, реки, обрывы,
  тропы, точки (NPC, враги, головоломки с 3+ решениями — `chain` заклинание или `weapon`; `model` — объект на точке), квесты, `placed` —
  дома и шатры, поставленные руками, и ряды вдоль линии (`along` + `spacing`: изгородь вокруг лагеря).
  Досягаемость и квесты `npm run walk` считает с решёнными головоломками, обходы — с нерешёнными. Описание — `docs/world/area.md`.
- `tools/` — `spell.ts` (проверить одно заклинание), `spell-autocheck.ts` (перебор раскладок → `reports/spell-autocheck.md`),
  `spell-practice.ts` (проверка мастерства → `reports/spell-practice.md`),
  `area-map.ts` (карта области → `docs/world/area-map.svg`), `terrain.ts` (рельеф → `build/terrain/`:
  heightmap.png/.r16, water.png/.r16, surfaces.png/.r8, terrain.json, props.json, points.json; превью `docs/world/terrain-preview.png`),
  `walk.ts` (проверка пешком → `reports/area-walk.md` + карта `docs/world/walk-map.png`), `preview.ts` (картинка
  области для обоих), `png.ts` (кодировщик PNG без зависимостей), `magic-paper.ts` + `magic-paper/` (бумажный тест →
  `docs/paper/magic-paper.html`: `calc.ts` — лист расчёта, сверяется с ядром в `tests/magic-paper.test.ts`; `cards.ts`,
  `sheets.ts`, `html.ts` — карточки и страницы; `build.ts` — сборка и проверка `data/magic/paper.json`).
- `web/` — веб-песочница (three.js из CDN, без сборщика): `app.js` — интерфейс, оружие, бой и журнал,
  `grimoire.js` — гримуар: сборка из блоков, шкала стабильности, закрытые блоки с подсказкой, готовые заклинания,
  сохранённые заклинания и части, слоты Q E R T G и круг на Tab, мастерство и знания мага (localStorage; в долине блоки
  открываются по ходу, на полигоне известны все), `scene.js` — сцена: собирает части `scene-*.js` и крутит цикл кадра
  (что в какой части — в начале файла: выбор цели, камера, ходьба, каст, особые заклинания, удар, бой, эффекты из `SceneCast.visual`).
  Часть — `createX(stage)`: берёт из общего объекта `stage` готовое, отдаёт в него своё; меняющееся и общее — в `stage.state`.
  Созданное позже себя зовёт через `stage.имя`. Связи проверяет `tests/web-modules.test.ts`;
  `models.js` — гуманоид, манекен, меч, гримуар из фигур three.js; `equipment.js` — меч и гримуар в руках,
  позы (стойка, удар, каст из гримуара, ходьба) собираются каждый кадр из состояния `pose`.
  `prop-grid.js` — отбор объектов квадратами карты, `cell-instances.js` — трава и мелочь только в кадре, `frame-slices.js` — её пересборка порциями по кадрам
  (числа — `render.json → props.cell, grass`);
  `valley-magic.js` — пятна магии на земле (один меш) и искры (одно облако частиц); `rage.js` — ярость воина, пока горит
  усиление (аура и угли — один набор частиц, вид из `warrior.json → inner.look`);
  `valley-enemies.js` — враги (один InstancedMesh на вид врага, далёкие не рисуются);
  `valley.js` — долина (`?place=valley`), собрана так же из частей `valley-*.js` (общий объект — `valley`; загрузка данных — `valley-load.js`,
  координаты и правила места — `valley-world.js`, враги, существа и добыча — `valley-life.js`): земля и вода — квадраты с уровнями подробности, сшитые в один меш
  (пересборка, когда камера отошла), объекты из `props.json` (один InstancedMesh на вид, в кадр попадают только
  видимые экземпляры), маркеры точек склеены, клик по земле — луч по карте высот (`rayGround`), мини-карта,
  ходьба по `makeWalker` из `src/world/walk.ts`; `terrain-worker.js` строит рельеф в фоне; `labels.js` — подписи
  через transform; `model-stream.js` — подробные модели догружаются по расстоянию (`render.json → props.ahead`,
  `tests/model-stream.test.ts`), `shared-textures.js` — одна картинка на все модели. Качество (дальности, тени, туман) — `data/render.json`; `?stats` — счётчик к/с и вызовов
  отрисовки. Правила скорости — `docs/world/performance.md`. Полигон с манекенами стоит на
  точке `arena` области; заклинание без цели-манекена реагирует с метками поверхности под точкой попадания.
  Магия отдаётся в браузер как `/spell/*.js`, мир — как `/world/*.js` (типы срезаются `tools/web.ts`);
  точка входа магии — `src/spell/browser.ts`. В браузерных модулях нельзя использовать Node API — оно только
  в `src/spell/load.ts`, `src/spell/index.ts` и `src/world/load.ts`.
- `engine/unity/com.fluxenweb.openfw/` — пакет Unity 6 (движок выбран 9 дек 2026): меню
  **OpenFW → Импорт долины…** собирает сцену из `build/terrain/` — Terrain, вода, объекты (префаб на вид, `PropInfo`
  с метками), точки (`AreaPoint`), `ValleyData` (метки земли, вода, правила ходьбы, квесты). Своих чисел нет —
  всё из выгрузки. **OpenFW → Добавить героя на старт** — герой (`HeroController`, правила шага, прыжок и лазание
  как в `walk.ts`) и камера от 3-го лица; ввод — и новый Input System, и старый. C# — версии 9, как в Unity 6 (решение автора
  13 дек; прежнее ограничение C# 5 снято). Ядро `Runtime/Core/` проверяется `dotnet build`/`dotnet test`, остальной код пакета
  (Editor, Runtime с UnityEngine) — только в Unity на Mac. Описание — README пакета.
- **Перенос на C#** (с 13 дек; план и «где мы» — `docs/engine/csharp-port.md`). Чистое ядро без UnityEngine —
  `engine/unity/com.fluxenweb.openfw/Runtime/Core/` (сборка `OpenFW.Core`, `noEngineReferences: true`; по решению автора
  13 дек — C# 9 и `netstandard2.1`, как в Unity 6): `Core/Json/` — JSON-дерево с порядком ключей и `undefined` как в JS,
  `Js` — `Math.round`, числа в тексте и прочее «как в JS», `DataFiles` — чтение `data/*.json`; `Core/Spell/` — перенос
  `src/spell/` 1:1, с 16 дек — вся магия: `Types`, `Props`, `BookCheck` + `Book` (проверка данных, те же сообщения), `Parse`, `Run`, `Cast`, `Rng`
  (mulberry32), `Mastery`, `Growth`, `Caster`, `MagicWorldRules` + `SpellEffects` (`world.ts`), `Summoning`, `Weapons`, `ArmsMastery`,
  `Enchanting`, `Inner`, `Gear`, `Learning`, `Scene`; вход — `MagicKit.Load`; `Core/World/` — мир и бой,
  с 17 дек целиком: рельеф, объекты, `GroundMagic` (`effects.ts`), `Walker` + `WalkGrid` (`walk.ts`), `States`, `Defense`, `Hero`, `Enemies`, `Allies`, `Combat`,
  `Puzzles` (проверки данных `routes.ts` и `findTraps` остались в TS), с 18 дек `HeroArms` и `StrikeLook` (`RageGlow`, `SlashShape` — вид ярости и взмаха без движка; оружие и тело героя: приёмы, мастерство,
  рост, ярость, броня, зачарование — тесты `HeroArmsTests`), с 22 дек `Fauna` и `Loot` (перенос `fauna.ts`, `loot.ts`; эталон — `tools/golden-life.ts`; в Unity — `Runtime/CreatureLife.cs`, ставит импорт `Editor/CreatureBuilder.cs`, удары и добыча — `HeroMagic.Wild.cs`, шейдер `ToonCreature`; охота волков — `Enemies.Hunt.cs`, добычу даёт `IWild`; дорога врагов — `PathSearch.cs`, `Enemies.Path.cs`; эталон — `tools/golden/hunts.ts`). Игра поверх ядра (с 17 дек) — `Runtime/Game/`: `GameWorld`
  (ядро в Play, шаг мира), `RageView` и `SlashView` (вид ярости и ударов, числа — `warrior.json → strikeLook`), `GrimoireView` (гримуар K и круг Tab на IMGUI; правила — `Core/Spell/Grimoire.cs` и `RadialMenu.cs`), `GrimoireStore` (сохранение гримуара и знаний), `PopupView` (подписи урона и слов над целью, правила — `Core/World/Popups.cs`, числа — `visual.json → popups`), `ProgressStore` (сохранение мастерства и роста: `Core/Spell/ProgressSave.cs`, файл `openfw-progress.json`), `HeroMagic` (слоты `visual.json → slots`, полёт `flight`, оружие: приёмы F Z H, рывок C, блок X, броня B, ярость M, цифры — оружие), `SpellLook`, `EnemyViews`, `HeroMagic.Foes.cs` (вид заклинаний врагов), `HeroMagic.Items.cs` (предметы мага),
  `GroundView` и `PropViews` (магия на земле и объектах), `AimMarker` (куда упадёт), `GameHud`; полёт — `Core/World/ShotPath`;
  таблицы — `StreamingAssets/OpenFW/data` (копирует импорт, `Editor/GameDataSync.cs`). TypeScript — эталон: правила меняются сначала в TS, потом в C#. Сверка — golden-файлы: `tools/golden.ts`
  (+ `tools/golden/`: цепочки из тестов, отчёта автопроверки, данных мира, перебора и случайные; опции каста; порча данных; сцена; оружие; истории роста)
  → `build/golden/`; `engine/dotnet/` — проекты для сборки и тестов без Unity (ссылаются на исходники пакета, чтобы `bin/`
  и `obj/` не попали в пакет; `OpenFW.Core.Tests` — NUnit, сравнивает с golden: числа с допуском 1e-6, строки точно).
- `tests/` — `node:test`.
- `docs/` — план, идеи, открытые вопросы по магии; `docs/engine/unity-status.md` — что сделано в Unity и что дальше; `docs/art/` — стиль 3D-моделей и метки «на глаз»
  (`style-guide.md`), кто какие модели делает (`asset-plan.md`), модульный набор домов и город (`building-kit.md`).

## Команды

Нужен Node.js ≥ 23.6 (TypeScript запускается напрямую, без сборки и без npm install).

```bash
npm test                                      # тесты
npm run spell -- "MOIST:15-WATER-ORB-COOL-THROW-FORWARD"   # одно заклинание (--blocks — список блоков;
                                              #   --mastery --control --available --seed --near --absent;
                                              #   --weapon=GREATSWORD --items=EMBER_WAND,TIDE_RING — руки и предметы)
npm run spell:autocheck                       # баланс → reports/spell-autocheck.md
npm run spell:practice                        # мастерство → reports/spell-practice.md
npm run sandbox                               # веб-песочница на http://localhost:5173
npm run build:web                             # статическая сборка песочницы в dist/
npm run area:map                              # карта области из data/area.json → docs/world/area-map.svg
npm run terrain                               # рельеф области → build/terrain/ (+ превью в docs/world/)
npm run walk                                  # проверка области пешком → reports/area-walk.md + docs/world/walk-map.png
npm run city:gen                              # план Рунгарда (улицы, кварталы, дома) → data/settlements.json
npm run city:map                              # картинка плана → docs/world/city-plan.svg
npm run paper                                 # бумажный тест → docs/paper/magic-paper.html (печать A4, 100%)
npm run models                                # модели окружения из data/models.json → art/models/ (.glb, .obj)
npm run summons -- <папка rpg-summons>        # модели призванных существ → art/models/summons/ (карты отдельно, LOD)
npm run golden                                # эталон магии для C# → build/golden/spell.json, book.json, magic.json
npm run golden:world                          # эталон рельефа и объектов для C# → build/golden/world.json
npm run golden:combat                         # эталон мира и боя для C# → build/golden/combat.json
npm run golden:life                           # эталон жизни существ для C# → build/golden/life.json
npm run golden:day                            # эталон смены дня и ночи для C# → build/golden/day.json
npm run shots:day                             # одни места утром, днём, вечером и ночью → build/shots/day/
dotnet test engine/dotnet/OpenFW.Core.Tests   # C#-ядро: сборка и сверка с build/golden/ (нужен .NET SDK 10;
                                              #   на этой Windows — ~/.dotnet/dotnet.exe, не в PATH)
```

После любого изменения `data/magic/`, `reactions.json`, `tags.json`, `growth.json` или `src/spell/`: `npm test && npm run spell:autocheck
&& npm run paper`, и посмотреть отчёт на перекосы и мёртвый контент (`tests/magic-paper.test.ts` падает, если лист
расчёта разошёлся с ядром — тогда поправить `tools/magic-paper/calc.ts` и текст листа). После изменения `mastery.json` —
ещё `npm run spell:practice`. После изменения `area.json`, `terrain.json` или `props.json` —
`npm test && npm run walk`: нет ли ловушек и не стал ли путь по квестам слишком длинным.
Решения головоломок и заклинания врагов — тоже магия: после изменения `data/magic/` — ещё `npm run walk`.
Перенос на C#: после изменения `data/magic/` или `src/spell/` — ещё `npm run golden && dotnet test engine/dotnet/OpenFW.Core.Tests`;
после изменения `src/world/` или данных мира и боя — `npm run golden:world && npm run golden:combat` и те же тесты;
после изменения `creatures.json`, `loot.json`, `fauna.ts`, `loot.ts` или `status.ts` — `npm run golden:life` и тот же `dotnet test`;
после изменения `daycycle.json`, `look.json` или `daycycle.ts` — `npm run golden:day` и тот же `dotnet test`;
не совпало — правило поменялось в TS, догнать его в `Runtime/Core/` (или поправить ошибку переноса).
После изменения `web/` или `data/render.json` — открыть `?place=valley&stats` и сравнить вызовы отрисовки
и к/с с таблицей в `docs/world/performance.md`. В цикле кадра — никаких новых объектов, поиска по DOM
и записи стилей без изменения; новые объекты сцены — склеивать или инстансить, а не плодить меши.

## Синтаксис TypeScript

Node запускает `.ts` через type stripping, поэтому: импорты с расширением `.ts`, типы —
через `import type`, без `enum`, `namespace` и parameter properties.

## Заклинание

Рецепт по ступеням (`docs/magic/vision.md`): `энергия → вещество? → форма? → явления (с усилителями) → направление → условие?`,
запись — блоки `ID[:N]` через дефис: `MOIST:15-WATER-ORB-COOL-THROW-FORWARD` (у энергии N — мана, у усилителя — ступень).

- **Энергия** — выбор «чистая / природная» × аспект (`materials.json → aspects`): чистая — любой аспект или без типа
  (`PURE`), чуть сильнее и вещество из неё дороже; природная — только аспекты с `natural: true`, дешевле рядом со своим.
  Склонность аспекта (`affinity`) усиливает «свои» явления: пространство — переместить, время — ускорить. Цель — любая
  способность из вымысла собирается из блоков; новые записи и пробелы — в `fiction.json`.
- **Шаги.** Энергия берётся из мира или создаётся; вещество получает свойства (температура, влага, вес… −2…+2);
  явления меняют свойства, а вещество отвечает по порогам (вода при −1 замерзает). Что вышло странно — `run.oddities`
  с объяснением: такое заклинание всё равно кастуется, но стабильность ниже.
- **Цена, сила, стабильность** — `cast.ts`; стабильность падает от странностей, новизны, слабого контроля мага,
  готового заклинания; сбой бросается по seed (виды — `stability.json`). Условие — ставка: выполнено — сильнее,
  нет — слабее (`sceneCondition` в песочнице проверяет по меткам цели).
- **Мастерство** растёт от правильной тренировки (разные места и цели), ржавеет от спама; уровень мага даёт запас маны
  и контроль. Каст в игре — `castAsMage`.
- **В мире** заклинание оставляет след (`impactFromSpell`): метки вещи реагируют с местом, вещество само ставит
  состояние (лёд, стена камня), урон — только от движущегося, по весу, твёрдости, температуре, остроте.
- **Призыв** — явление «Призвать» оживляет то, что перед ним: существо собирается из свойств вещества (камень —
  крепкий медленный голем, огонь — хрупкий дух, который жжёт), дерётся за мага (`src/world/allies.ts`), враги бьют его.
- **Подчинение** — явление «Подчинить» ставит цели состояние с `turned: true` (`combat.json → states.charmed`): враг бьёт своих,
  свои — его (`enemies.ts → thinkTurned`). Сильный сопротивляется: берёт, только если здоровья ≤ сила × `world.json → charm.hpPerPower`.
- **Остановка времени** — явление «Остановить» ставит состояние с `paused: true` (`combat.json → states.timestopped`): враг замирает
  целиком, его замах и другие состояния ждут. На себя — все в `world.json → timeStop.radius` вокруг мага, на цель — одна; секунды от силы.
- **Ещё явления:** «Отравить» (`poisoned` — урон во времени), «Двойник» (иллюзия-приманка, сама не бьёт), «Развеять» (антимагия:
  снимает `world.json → dispel.states` и срывает каст; на себя — `antimagic`, `spells: 0` в `combat.json`), «Воскресить» (павший
  враг или своё существо встаёт духом на время, потом снова падает — `world.json → raise`, `allies.ts → specFromFallen`).
- **Высшие блоки** (`high: true` в `blocks.json`: Остановить, Воскресить) — маг ниже `stability.json → penalties.high.minLevel`
  держит их хуже (штраф за каждый недостающий уровень; `castAsMage` передаёт уровень).
- **Блоки надо получить** (`learning.json`): своё заклинание — только из изученных; готовое — можно и с
  незнакомыми, но со штрафом.
- **Оружие** — `weapons.json`: урон, скорость, дальность, метки клинка (реагируют с целью); вид оружия — готовые
  приёмы (F Z H в песочнице) и мастерство вида (этап О2). Зачарование клинка — направление «На оружие» (`WEAPON`,
  `src/spell/enchant.ts`, `world.json → enchant`): метки и состояния вещества на ударах, урон сильнее, держится секунды.
- **Руки и предметы мага** (О3) — `kit.gear(оружие, предметы)` → `CastOptions.gear`: вид оружия занимает `hands`; обе руки
  заняты без посоха или жезла — `stability.json → penalties.hands.busy`. Предметы (`magic/items.json`): стабильность, контроль,
  мана к запасу (`kit.pool(level, gear.mana)`), склонность к аспекту (заклинание этого аспекта ×`aspectPower`). Посох —
  оружие-фокус (`weapons.json → focus`). Броня реагирует по свойствам: `defense.armorTags()` добавляется к меткам героя в `combat.ts`.
- **Мана воина** (О4) — `warrior.json → inner`: усиление по кнопке (M в песочнице). Пока включено, тратит `drain` маны в секунду
  (`defense.ts → innerDrain`, кончилась — гаснет), а тело сильнее (`innerBody` → `defense.setBoost`: скорость, лечение, выносливость,
  физический урон); удар тратит ещё немного маны, урон и эффекты оружия сильнее (`empowerMove`). Сила растёт с уровнем тела.
- **Стиль и рост** (К1–К2) — `growth.ts`: действие, которое научило, даёт очки стилю; `learnBoost` → `PracticeCase.boost` и
  `arms.record(…, boost)`. Тело растёт от оружия и защиты → `defense.setMax`; общий уровень — опыт мага + тела.
