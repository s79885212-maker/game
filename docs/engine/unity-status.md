# Unity: что сделано и как продолжать

Обновлено: 17 декабря 2026 (проверка на Mac ветки `feature/csharp-magic`, раздел 1а). Для сокомандника, который продолжает работу над Unity-частью.
Сначала прочитайте `CLAUDE.md` (правила проекта), потом этот файл, потом README пакета
`engine/unity/com.fluxenweb.openfw/README.md`.

## Ветки

| Ветка | Что в ней | Состояние |
|---|---|---|
| `main` | песочница, ядро магии, мир, пакет Unity (импорт долины, герой) | влит PR #1 |
| `feature/prop-models` | 3D-модели объектов из `art/models/` вместо фигур + `.meta` пакета | отправлена, ждёт ревью/слияния |
| `feature/look-terrain` | вид «как в Genshin»: земля, трава, вода, горы, небо; документы по арту; этот отчёт | отправлена, строится поверх `feature/prop-models` |

Сливать по порядку: сначала `feature/prop-models`, потом `feature/look-terrain`.

## 1а. Проверка на Mac 17 дек (ветка `feature/csharp-magic` → `feature/mac-check-csharp`)

Unity 6000.7.0f1, URP 17.7, тестовый проект вне репозитория, пакет по пути. Всё, что было «проверить на Mac»:

| Что | Итог |
|---|---|
| `npm test` | 194 из 194 |
| `dotnet test engine/dotnet/OpenFW.Core.Tests` | **59 из 59** (SDK 10.0.303 из Unity: `Unity.app/Contents/Resources/Scripting/DotNetSdk/dotnet`; перед этим `npm run golden`, `golden:world`, `golden:combat`) |
| Компиляция пакета с `Runtime/Core/` | **0 ошибок, 0 предупреждений**; собраны `OpenFW.Core.dll`, `OpenFW.Runtime.dll`, `OpenFW.Editor.dll`. Только подсказка `info CS9236` (`Runtime/Core/Spell/Cast.cs:217` — лямбда без явных типов параметров, компиляция медленнее; не ошибка) |
| Импорт мира 2048 м | **падал** — исправлено (ниже). Теперь 17–25 с: 29 684 объекта (26 351 — деревьями земли), 38 точек, 444 дома города, 470 участков |
| Переимпорт | **деревья пропадали** — исправлено (ниже) |
| Дальность деревьев против тумана | деревья до 340 м, дымка до 1100 м — вдали тёмные пятна лесов. Исправлено: `look.json → trees.far` = 1000 |
| Дома: LOD | сделано: 3 уровня (`_lod0` → `_lod1` с 25 м → `_lod2` с 60 м, как в песочнице), коттедж 25 352 → 7 529 → 28 треугольников |
| Дома: атлас `.mtl` после копии | ок — дерево, камень, фахверк с текстурой |
| FPS с травой и миром 2048 м | **не замерено**: в пакетном режиме честных к/с нет — нужно открыть редактор (раздел 5, п. 1) |

Найденные и исправленные ошибки:

1. **OBJ природы с битыми номерами UV** (`tools/models/export.ts → toObj`): счётчик `vt` был общий с `v`/`vn`, а UV пишутся
   только у деталей с текстурой (у коры их нет) — листва ссылалась на чужие или несуществующие UV, импорт в Unity
   падал в `ObjModel.Parse` (`ArgumentOutOfRangeException`). Счётчик `vt` теперь свой, 26 OBJ деревьев пересобраны
   (`npm run models`), в `tests/nature.test.ts` — проверка, что номера в гранях не выходят за записанное.
2. **Переимпорт без деревьев**: префабы видов, загруженные до очистки `Generated/Materials` (старой долиной в сцене),
   оставались в памяти со ссылками на удалённые материалы; `SaveAsPrefabAsset` с тем же содержимым их не обновлял —
   Terrain писал «couldn't be instanced because one of the materials is missing» и не рисовал ни одного дерева.
   Теперь префаб после сохранения перечитывается (`PropBuilder.SavePrefab`), а старая земля удаляется до очистки папок.
3. **Леса вдали пропадали**: `PropBuilder` ставил дальность деревьев из `render.json → props.far` (340 м, это для браузера).
   Новое поле `data/look.json → trees.far` (проверка — `src/world/look.ts`: не дальше `sky.fog.far`), применяется после расстановки.

Снимки: `shots/mac-1217-start.jpg`, `mac-1217-overview.jpg`, `mac-1217-forest.jpg`, `mac-1217-village.jpg`.

## 1. Проверка пакета на Mac (по `docs/engine/mac-check.md`) — пройдена

- Mac: MacBook Neo (A18 Pro, 8 ГБ), macOS 27.2. Unity **6000.7.0f1**, URP 17.7, Input System 6.7.
- `npm test` — все тесты проходят (сейчас 104), `npm run terrain` — `build/terrain/` полная.
- Компиляция пакета: **0 ошибок**, 3 предупреждения об устаревшем API (см. ниже).
- Импорт долины: 4,6 с — 400×400 м, 1090 объектов, 19 точек, 2 квеста. Console: 0 ошибок.
- Герой: ходит, подсказка «Под ногами: Луг (flammable, organic)», Play 5 раз без ошибок.
- Stats в Play (вид с героя): 120 тыс. треугольников, 270 draw calls, GPU 8 мс на кадр.
  FPS 6–8 — замер снят с окном Unity **не в фокусе** (редактор в фоне сам режет частоту). **Нужен повторный замер.**

Скриншоты проверки: `shots/check-hero-start.jpg`, `shots/check-stats.jpg`.

Предупреждения (работают, но устарели в 6000.7; править через `#if UNITY_6000_7_OR_NEWER`, чтобы пакет собирался и в 6000.0):

| Файл | Что | Замена |
|---|---|---|
| `Editor/PropBuilder.cs:18` | `StaticEditorFlags.OccludeeStatic` | GPU Occlusion Culling; пока можно оставить |
| `Editor/HeroSetup.cs:26` | `FindObjectsByType<T>(FindObjectsSortMode)` | `FindObjectsByType<T>()` |
| `Editor/PipelineMaterials.cs:61` | `MaterialGlobalIlluminationFlags.RealtimeEmissive` | `RealtimeIndirectEmission` |

## 2. 3D-модели объектов (`feature/prop-models`)

- У вида в `data/props.json` можно указать `model` (файл `.fbx`/`.obj` в `art/models/`, Git LFS) и `modelYaw`.
- Импорт копирует `art/models/` в `Assets/OpenFW/Models/`, подгоняет модель под высоту фигур вида, ставит основанием
  на землю. Нет файла — остаются фигуры и предупреждение. Проверено на тестовой OBJ.
- Описание: `art/models/README.md`, раздел в README пакета.

## 3. Вид «как в Genshin» (`feature/look-terrain`)

Аниме cel-shading: свет ступенькой, холодная сиреневая тень, светлая кайма по силуэту. Все числа и цвета —
`data/look.json`, проверка — `src/world/look.ts` (+ `tests/look.test.ts`), выгрузка — `build/terrain/look.json`.

| Что | Где | Как устроено |
|---|---|---|
| Общий свет | `Shaders/OpenFWToon.hlsl`, `Runtime/ValleyLook.cs` | порог и мягкость света, цвет тени, кайма, ветер — глобальные параметры шейдеров; крутить можно в инспекторе `Valley → ValleyLook` |
| Земля | `Shaders/ToonTerrain.shader` | три карты тонов (основной/второй/светлый) на поверхность, пятна шумом, чёткие рваные границы; на крутом — скала пятнами с мхом |
| Трава | `Runtime/GrassField.cs`, `Shaders/ToonGrass.shader` | пучки вокруг камеры через GPU instancing квадратами по 8 м; у корня цвет земли, кончик светлее, ветер, плавное исчезновение вдали. Плотность по поверхностям, нет травы в воде и на крутом |
| Вода | `Shaders/ToonWater.shader` | глубина в каждом пикселе по карте высот (текстура `GroundHeight`), бирюза → синь, видно дно, отражение берегов и неба, рябь по течению, пена, блёстки; формулы — `WaterMath.hlsl`, описание — `docs/art/water.md` |
| Дальние горы | `Editor/LookBuilder.cs` (BuildMountains), `Shaders/ToonMountains.shader` | кольцо за краем карты: зелень, скала, снег; декорация |
| Небо, солнце, дымка | `Shaders/SkyGradient.shader`, BuildSky | градиент неба с диском солнца, солнце по высоте/азимуту, линейный туман |

Работает только в URP. В другом конвейере или без `look.json` — старый простой вид и предупреждение в Console.

Скриншоты: `shots/look-start.jpg`, `look-river.jpg`, `look-overview.jpg`, `look-village.jpg`, `look-meadow_low.jpg`, `look-edge.jpg`.

![Старт](shots/look-start.jpg)
![Река](shots/look-river.jpg)
![Сверху](shots/look-overview.jpg)

### Графика (21 дек, ветка `feature/unity-game-fixes`, **в Unity не проверялась**)

| Что | Где | Числа (`look.json`) |
|---|---|---|
| Тени солнца: дальность, каскады, разрешение, мягкость | `Editor/GraphicsSetup.cs` (настройки URP проекта) | `shadows` |
| Затенение в углах (SSAO, поверх картинки) | `Editor/GraphicsSetup.cs` (рендерер URP проекта) | `ssao` |
| Свечение, цвет, сглаживание SMAA | Volume `Valley/PostProcessing`, камеру включает `ValleyLook` | `post` |
| Облака | `Shaders/SkyGradient.shader` | `clouds` |
| Кромка воды: мягкий край и свой расчёт высоты по узлам | `Shaders/ToonWater.shader` | `water.edge` |

Тени и SSAO меняют ассеты конвейера в самом проекте Unity; `enabled: false` — не трогать.

**Проверить на Mac:** `npm run terrain` → переимпорт; Console без ошибок и без предупреждений «нет настройки»; тени у дальних деревьев; у оснований домов затенение; заклинания светятся, но трава и небо не «горят»; облака плывут; берег без ступенек; замерить FPS с включённым и выключенным (`shadows`, `ssao`, `post`).

### Мелочь под ногами и обжитая деревня (21 дек, **в Unity не проверялась**)

Мелочь из `data/clutter.json`: правило — `Core/World/Clutter.cs` (те же места, что в песочнице, тесты `ClutterTests`),
рисует `Runtime/ClutterField.cs` (instancing, `clutter.json → unity`), при импорте ставит `Editor/ClutterBuilder.cs`.
Ковёр `field` не переносится — в Unity своя трава. В деревне (`area.json`) — дорожки к дверям, колодец, прилавки,
телега, сено, дрова, фонари, плетни и огород; в лагере разбойников и у охотника — припасы и брёвна.

**Проверить на Mac:** `npm run terrain` → переимпорт; в Console нет «нет модели мелочи»; у героя под ногами камешки и
пучки, они не лезут на дорожки и сквозь дома; деревья после переимпорта не розовые; замерить FPS с `clutter.json →
unity.enabled` да и нет.

### Призванные существа (22 дек, **в Unity не проверялись**)

Пять моделей (камень, лава, лёд, огонь, вода) со своими шейдерами, светом, частицами и уровнями подробности; остальные — простые
фигуры. Заодно: HDR, тонмаппинг Neutral, виньетка, Bloom 0,7 от порога 1, свет огней на земле, траве и деревьях
(`look.json → post, lights`), пакет glTFast в зависимостях. Как устроено и список «Проверить на Mac» — `docs/art/summons.md`.

## 4. Как проверить у себя

1. В репозитории: `git switch feature/look-terrain`, `npm test`, `npm run terrain`.
2. Проект Unity 6 на **URP** (Universal 3D), пакет подключён из `engine/unity/com.fluxenweb.openfw/package.json`
   (Package Manager → «+» → Add package from disk). Проект — **вне** папки репозитория.
3. Открыть сцену → **OpenFW → Импорт долины…** → `<репозиторий>/build/terrain` (повторно — **Переимпортировать долину**).
4. **OpenFW → Добавить героя на старт** → **Play**. Окно Game в фокусе, кнопка **Stats**: записать FPS и Batches.
5. Если медленно — уменьшить в `data/look.json` `grass.radius` (дальность травы) или `grass.density`,
   затем `npm run terrain` и переимпорт.

Снимки без окна редактора (удобно после правок шейдеров и `look.json`): скрипт `engine/unity/dev/DevShot.cs` —
как запускать, написано в его шапке.

## 5. Что осталось (по порядку)

1. **Замер скорости** с травой на Mac (окно в фокусе) и запись в `docs/world/performance.md` (раздел для Unity).
   Теперь важнее: мир 2048 м, 26 тыс. деревьев до 1000 м. Если медленно — уменьшить `look.json → trees.far` или `grass.radius`.
2. **Кромка воды** у берега местами идёт мелкими ступеньками — сгладить (больше разрешение сетки воды или
   смягчение по карте высот в шейдере).
3. **Облака** на небе — пока нет.
4. **Объекты в стиле**: дома, деревья, камни сейчас — фигуры в простом освещении. Перевести на toon-материал и
   сделать модели по `docs/art/style-guide.md`; кто что делает (код / Meshy / Blender) — `docs/art/asset-plan.md`.
5. **Модульный набор домов и город** — предложение в `docs/art/building-kit.md` (формат `data/buildings.json`, `settlements`).
   13 дек пришёл набор (`art/models/buildings/`): 5 домов стоят в долине как виды `cottage`…`farmhouse` с `model` = LOD0 `.obj`
   и `modelFit: "origin"` (импорт ставит дом как сделан, не подгоняя под фигуры). **Не сделано в Unity:** уровни
   подробности (LODGroup из `_lod1`/`_lod2`), проверка, что `.mtl` находит атлас `textures/town_atlas.png` после копии.
   **17 дек сделано:** LODGroup из `webLods` (те же расстояния, что в песочнице; файл — `.obj` рядом с `.glb`), атлас находится.
   Дома города (`townhouse_*`, `poor_house`…) пока фигуры — для них нужны модели.
6. ~~Предупреждения устаревшего API (раздел 1).~~ Исправлено 11 дек через `#if UNITY_6000_7_OR_NEWER`
   (в 6000.0 — старые вызовы). ~~Проверить на Mac~~ — 17 дек: 0 предупреждений.
7. Персонажи и NPC — через Meshy + доводка, правила в `style-guide.md`.
8. **Перенос ядра на C#** (с 13 дек, `docs/engine/csharp-port.md`): сборка `Runtime/Core/` (`OpenFW.Core`, без UnityEngine,
   C# 9) — с 17 дек в ней вся магия, мир и бой; проверена `dotnet build`/`dotnet test` на Windows, в Unity ещё не открывалась. **Проверить на Mac:** пакет
   компилируется (0 ошибок в Console), у новых файлов `.meta` уже есть (сделаны вручную — Unity их примет как есть).
   **17 дек на Mac:** компилируется, 0 ошибок и предупреждений; `dotnet test` — 59/59. Дальше — «Игра в Unity» (`csharp-port.md`).
   **18 дек (не на Mac):** ветка `feature/unity-game-fixes` — головоломки, прицел, лёд и пачка «воин» (оружие, рывок, блок, броня,
   ярость, зачарование), вид ярости и ударов, **19 дек — гримуар (K) и круг Tab** со знаниями мага и сохранением; **сохранение мастерства и роста** (`openfw-progress.json`); **подписи урона над целью**; `dotnet test` 127/127. Списки «проверить на Mac» одним проходом — в `csharp-port.md` (разделы пачек 1–5).

9. **Дальность деревьев** (17 дек): туман доходит до 1100 м, а объекты рисовались до 340 м — лес обрывался.
   Теперь высокие деревья (выше `props.bigHeight` = 5 м) с дальним уровнем модели видны до `props.bigFar` = 1100 м
   (`render.json`), остальное — как было. **Проверить на Mac:** лес на горизонте не обрывается, к/с в лесу; если
   просели — уменьшить `bigFar`.
10. **Жизнь существ** (17 дек): `Runtime/CreatureLife.cs` + ядро `Core/World/` (`Fauna`, `Loot`, `States`), сверено с
   TypeScript (`npm run golden:life`, `dotnet test`). **Проверить на Mac:** компилируется, олени пасутся и убегают.
   Охота волков — пока только в песочнице.

## 6. Правила, которые важно не нарушить

- Все числа — в `data/*.json`; в C# и шейдерах только правила. Новый параметр вида → поле в `look.json`,
  проверка в `src/world/look.ts`, класс в `Editor/LookFiles.cs`.
- C# — версии 9, как в Unity 6 (с 13 дек; раньше было C# 5 ради проверки `csc` без Unity). Ядро `Runtime/Core/` — без UnityEngine,
  проверяется `dotnet test engine/dotnet/OpenFW.Core.Tests`.
- `.meta`-файлы пакета коммитить отдельным коммитом. Изменения — через ветку и PR.
- После правок `data/` — `npm test && npm run terrain`, потом переимпорт в Unity.

## 7. Промт для Claude Code, чтобы продолжить

```
Ты в репозитории игры OPENFW, ветка feature/mac-check-csharp (или main после слияния). Прочитай CLAUDE.md,
docs/engine/unity-status.md, engine/unity/com.fluxenweb.openfw/README.md и docs/art/style-guide.md.
Продолжай с раздела «Что осталось» в unity-status.md, начиная с пункта <номер>.
Проверяй вид снимками через engine/unity/dev/DevShot.cs (в тестовом проекте URP вне репозитория).
Числа — только в data/look.json. Ничего не коммить без моего согласия.
```
