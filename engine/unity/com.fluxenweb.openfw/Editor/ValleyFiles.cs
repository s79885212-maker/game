// Чтение build/terrain/ — того, что выгружает npm run terrain (tools/terrain.ts).
// Классы ниже повторяют поля JSON; лишние поля (_note и др.) JsonUtility пропускает,
// отсутствующие числа становятся 0 (так и задумано: x, y, z и glow у фигур необязательны).
using System;
using System.IO;
using UnityEngine;

namespace OpenFW.Import
{
    [Serializable]
    public class TerrainMeta
    {
        public string area;
        public float size;
        public int resolution;
        public float cellSize;
        public float heightScale;
        public float[] heightRange;
        public WalkMeta walk;
        /// <summary>Шаг сетки глади воды в клетках.</summary>
        public int waterStep;
        public SurfaceMeta[] surfaces;
    }

    [Serializable]
    public class WalkMeta
    {
        public float slope;
        public float wadeDepth;
        public float speed;
        public float heroRadius;
        public float jumpHeight;
        public float gravity;
        public string climbTag;
        public float climbReach;
        public float climbSpeed;
    }

    [Serializable]
    public class SurfaceMeta
    {
        public int index;
        public string id;
        public string name;
        public string[] tags;
        public string color;
    }

    [Serializable]
    public class PropsFile
    {
        public DrawMeta draw;
        /// <summary>Папка моделей (art/models) относительно папки выгрузки.</summary>
        public string modelsDir;
        /// <summary>Папка data/ относительно выгрузки — для игры (ядро C# читает таблицы).</summary>
        public string dataDir;
        public PropKind[] kinds;
        public PropInstance[] instances;
    }

    /// <summary>Дальность прорисовки из data/render.json: дальше far объект не виден, мелочь ниже smallHeight — дальше smallFar.</summary>
    [Serializable]
    public class DrawMeta
    {
        public float far;
        public float smallHeight;
        public float smallFar;
        /// <summary>Высокие деревья (не ниже bigHeight) с дальним уровнем модели видны до bigFar; 0 — как far.</summary>
        public float bigHeight;
        public float bigFar;
        public float casterHeight;

        /// <summary>Дальше этого Terrain не рисует деревья вовсе: наибольшая из дальностей.</summary>
        public float TreeDistance => Math.Max(far, bigFar);
    }

    [Serializable]
    public class WebLod
    {
        public string model;
        public float from;
    }

    [Serializable]
    public class PropKind
    {
        public string id;
        public string name;
        public string[] tags;
        public float radius;
        /// <summary>Виды, в которые этот превращается от магии (значения becomes без «исчез»).</summary>
        public string[] becomesKinds;
        /// <summary>Как близко можно лезть к объекту с меткой лазания, м; 0 — общее climbReach.</summary>
        public float climb;
        public PropPart[] parts;
        /// <summary>3D-модель вместо фигур: путь внутри art/models ("nature/pine.fbx"). Пусто — фигуры.</summary>
        public string model;
        /// <summary>Поворот модели, градусы против часовой сверху.</summary>
        public float modelYaw;
        /// <summary>
        /// Как ставить модель: пусто или "height" — под высоту фигур, основанием на землю, серединой над точкой;
        /// "origin" — как сделана, в метрах, её ноль — точка на земле (дома из набора зданий: фундамент в земле).
        /// </summary>
        public string modelFit;
        /// <summary>
        /// Вид из россыпи (лес, кусты, камни): рисуется деревьями Terrain, а не объектами сцены.
        /// Поля пока нет в выгрузке — тогда решает список PropBuilder.ScatterKinds.
        /// </summary>
        public bool scatter;
        /// <summary>
        /// Набор моделей природы (npm run models): путь без расширения внутри art/models ("nature/pine").
        /// Файлы: nature/pine_a_lod0.obj, _a_lod1.obj (при двух дальностях), общий nature/pine_far.obj.
        /// </summary>
        public string modelSet;
        /// <summary>Уровни подробности модели (как в песочнице): дальше from м — файл model с расширением model (.obj).</summary>
        public WebLod[] webLods;
        /// <summary>Сколько вариантов в наборе (a, b, c…). Вариант экземпляра — PropInstance.variant.</summary>
        public int modelVariants;
        /// <summary>С каких расстояний (м) — следующий уровень подробности: [lod1, дальний] или [дальний].</summary>
        public float[] modelLods;
        /// <summary>
        /// Дальний уровень набора: пусто или "shared" — общий _far; "own" — у каждого варианта свой _lod2 (дома Рунгарда),
        /// такие модели ставятся обычным импортом Unity — со своей текстурой (атлас домов), а не разбором природы.
        /// </summary>
        public string modelFar;
    }

    /// <summary>Фигура вида: size — [x, высота, z], y — низ над основанием, x/z — сдвиг (z — на юг).</summary>
    [Serializable]
    public class PropPart
    {
        public string shape;
        public float[] size;
        public float x;
        public float y;
        public float z;
        public string color;
        public float glow;
    }

    /// <summary>Объект: x — на восток, z — на юг от центра карты, rotY — градусы против часовой сверху.</summary>
    [Serializable]
    public class PropInstance
    {
        public string kind;
        public float x;
        public float y;
        public float z;
        public float rotY;
        public float scale;
        public string point;
        /// <summary>Вариант модели из набора вида (modelSet): 0 — a, 1 — b… Тот же, что в песочнице (propVariant).</summary>
        public int variant;
    }

    /// <summary>Натуральные тропинки (npm run terrain → paths.json): готовые ленты поверх земли.</summary>
    [Serializable]
    public class PathsFile
    {
        public float lift;
        public PathTrail[] trails;
        /// <summary>Живая трава у дорог и между колеями: x, z (от центра карты, z — на юг), поворот в градусах, размер — подряд.</summary>
        public float[] tufts;
    }

    /// <summary>
    /// Лента одной тропы: rows строк поперёк тропы по across точек. pos — x, y, z подряд (x — на восток,
    /// z — на юг от центра карты), rgba — цвет и непрозрачность 0..255 на точку.
    /// </summary>
    [Serializable]
    public class PathTrail
    {
        public string road;
        public int across;
        public int rows;
        public float[] pos;
        public int[] rgba;
        /// <summary>Место точки на дороге, по 4 числа: м от края, м от колеи, вбок от середины по x и z (z — на юг).</summary>
        public float[] at;
        /// <summary>Вокруг точки трава (1) или голая земля города (0).</summary>
        public float[] turf;
    }

    [Serializable]
    public class PointsFile
    {
        public PointMeta[] points;
        public QuestMeta[] quests;
    }

    [Serializable]
    public class PointMeta
    {
        public string id;
        public string kind;
        public string name;
        public float x;
        public float y;
        public float z;
        public string note;
        public string quest;
        public string model;
        public SolutionMeta[] solutions;
    }

    [Serializable]
    public class SolutionMeta
    {
        public string text;
        public string chain;
    }

    [Serializable]
    public class QuestMeta
    {
        public string id;
        public string name;
        public string[] steps;
        public string note;
    }

    /// <summary>
    /// settlements.json: города и деревни, участки под постройки (стоят и зарезервированные).
    /// Координаты — как в props.json: x — на восток, z — на юг от центра карты, rotY — против часовой сверху.
    /// </summary>
    [Serializable]
    public class SettlementsFile
    {
        public LotUseMeta[] uses;
        public SettlementMeta[] settlements;
        public LotMeta[] lots;
    }

    /// <summary>Назначение участка (замок, лекарь, лавка…) и его обычный размер [ширина по фасаду, глубина], м.</summary>
    [Serializable]
    public class LotUseMeta
    {
        public string id;
        public string name;
        public string group;
        public float[] size;
        public string note;
    }

    [Serializable]
    public class SettlementMeta
    {
        public string id;
        public string name;
        public float x;
        public float z;
        public float rotY;
        public string note;
    }

    /// <summary>Участок: status "built" — дом уже стоит (building — его вид в props.json), "reserved" — место оставлено пустым.</summary>
    [Serializable]
    public class LotMeta
    {
        public string settlement;
        public string id;
        public string use;
        public string useName;
        public string group;
        public string name;
        public string status;
        public string building;
        public string district;
        public float x;
        public float y;
        public float z;
        /// <summary>Вдоль фасада, м (локальная ось x).</summary>
        public float width;
        /// <summary>Вглубь от фасада, м (локальная ось z; фасад при rotY = 0 смотрит на юг).</summary>
        public float depth;
        public float rotY;
        public string note;
    }

    /// <summary>Звери: виды, особи и рои мотыльков (creatures.json). Координаты — как в props.json; rotY 0 — лицом на юг.</summary>
    [Serializable]
    public class CreaturesFile
    {
        public SpeciesMeta[] species;
        /// <summary>Модель мотылька: путь без расширения внутри art/models.</summary>
        public string moth;
        public CreatureMeta[] creatures;
        public SwarmMeta[] swarms;
    }

    [Serializable]
    public class SpeciesMeta
    {
        public string id;
        public string name;
        /// <summary>Путь внутри art/models без уровня и расширения ("creatures/deer" → deer_lod0.glb…).</summary>
        public string file;
        /// <summary>Вид врага из combat.json; пусто — мирный.</summary>
        public string enemy;
        public float height;
        /// <summary>С какого расстояния включается каждый уровень, м.</summary>
        public float[] lodDistances;
    }

    [Serializable]
    public class CreatureMeta
    {
        public string species;
        public float x, y, z;
        public float rotY;
        public float scale;
        public int herd;
    }

    [Serializable]
    public class SwarmMeta
    {
        public string at;
        public float x, y, z;
        public int count;
        public float radius, heightMin, heightMax;
    }

    /// <summary>Всё содержимое build/terrain/ в памяти.</summary>
    public class ValleyFiles
    {
        public TerrainMeta terrain;
        public PropsFile props;
        public PointsFile points;
        /// <summary>Вид воды: течение, бурление, муть, метры до берега — 4 байта на узел, строки с севера на юг; null — старая выгрузка.</summary>
        public byte[] waterLook;
        /// <summary>Высоты 0..65535, строки — с севера на юг.</summary>
        public ushort[] heights;
        /// <summary>Уровень воды 0..65535 (0 — суша) — и те же байты как есть, для ValleyData.</summary>
        public ushort[] water;
        public byte[] waterRaw;
        public byte[] surfaces;
        /// <summary>Полный путь к art/models на диске (папки может не быть).</summary>
        public string modelsDir;
        /// <summary>Полный путь к data/ репозитория или null (старая выгрузка).</summary>
        public string dataDir;
        /// <summary>Поселения и участки; null — в выгрузке нет settlements.json (она старее поселений).</summary>
        public SettlementsFile settlements;
        /// <summary>Натуральные тропинки-ленты; null — в выгрузке нет paths.json (она старее троп).</summary>
        public PathsFile paths;
        /// <summary>Звери и мотыльки; null — в выгрузке нет creatures.json (она старее зверей).</summary>
        public CreaturesFile creatures;
        /// <summary>
        /// Поверхность для цвета земли: под дорогами — соседняя трава (саму дорогу рисует лента). Нет файла — surfaces.
        /// Магия, шаги и ходьба по-прежнему читают surfaces.
        /// </summary>
        public byte[] lookSurfaces;

        static readonly string[] Required =
        {
            "terrain.json", "heightmap.r16", "water.r16", "surfaces.r8", "props.json", "points.json",
        };

        /// <summary>Читает папку. Ошибка — понятным текстом: чего нет и что запустить.</summary>
        public static ValleyFiles Load(string dir)
        {
            foreach (string name in Required)
            {
                if (!File.Exists(Path.Combine(dir, name)))
                {
                    throw new Exception(string.Format(
                        "В папке {0} нет {1}.\nВыберите build/terrain в репозитории игры или запустите там npm run terrain.",
                        dir, name));
                }
            }
            ValleyFiles f = new ValleyFiles();
            f.terrain = JsonUtility.FromJson<TerrainMeta>(File.ReadAllText(Path.Combine(dir, "terrain.json")));
            f.props = JsonUtility.FromJson<PropsFile>(File.ReadAllText(Path.Combine(dir, "props.json")));
            f.points = JsonUtility.FromJson<PointsFile>(File.ReadAllText(Path.Combine(dir, "points.json")));
            int n = f.terrain.resolution * f.terrain.resolution;
            f.heights = ReadR16(Path.Combine(dir, "heightmap.r16"), n);
            f.waterRaw = File.ReadAllBytes(Path.Combine(dir, "water.r16"));
            f.water = ReadR16(Path.Combine(dir, "water.r16"), n);
            f.surfaces = File.ReadAllBytes(Path.Combine(dir, "surfaces.r8"));
            // Карта вида воды — только картинка: в старой выгрузке её нет, тогда вода без течения и пены.
            string flow = Path.Combine(dir, "waterflow.rgba8");
            if (File.Exists(flow))
            {
                f.waterLook = File.ReadAllBytes(flow);
                if (f.waterLook.Length != n * 4) f.waterLook = null;
            }
            if (f.surfaces.Length != n)
            {
                throw new Exception(string.Format("surfaces.r8: ожидалось {0} байт, а их {1}. Пересоберите npm run terrain.", n, f.surfaces.Length));
            }
            if (f.terrain.walk == null || f.terrain.walk.slope <= 0f || f.terrain.waterStep < 1)
            {
                throw new Exception("В terrain.json нет правил ходьбы (walk) или шага воды (waterStep) — файл от старой версии. Запустите npm run terrain.");
            }
            if (f.props.draw == null || f.props.draw.far <= 0f)
            {
                throw new Exception("В props.json нет дальности прорисовки (draw) — файл от старой версии. Запустите npm run terrain.");
            }
            f.modelsDir = string.IsNullOrEmpty(f.props.modelsDir) ? null : Path.GetFullPath(Path.Combine(dir, f.props.modelsDir));
            f.dataDir = string.IsNullOrEmpty(f.props.dataDir) ? null : Path.GetFullPath(Path.Combine(dir, f.props.dataDir));
            // Необязательный файл: старые выгрузки без поселений импортируются как раньше.
            string settlementsPath = Path.Combine(dir, "settlements.json");
            if (File.Exists(settlementsPath))
            {
                f.settlements = JsonUtility.FromJson<SettlementsFile>(File.ReadAllText(settlementsPath));
                if (f.settlements != null)
                {
                    if (f.settlements.uses == null) f.settlements.uses = new LotUseMeta[0];
                    if (f.settlements.settlements == null) f.settlements.settlements = new SettlementMeta[0];
                    if (f.settlements.lots == null) f.settlements.lots = new LotMeta[0];
                }
            }
            string lookPath = Path.Combine(dir, "surfaces_look.r8");
            f.lookSurfaces = File.Exists(lookPath) ? File.ReadAllBytes(lookPath) : f.surfaces;
            if (f.lookSurfaces.Length != n) f.lookSurfaces = f.surfaces;
            // Тропинки — тоже необязательны.
            string pathsPath = Path.Combine(dir, "paths.json");
            if (File.Exists(pathsPath)) f.paths = JsonUtility.FromJson<PathsFile>(File.ReadAllText(pathsPath));
            // Звери — тоже.
            string creaturesPath = Path.Combine(dir, "creatures.json");
            if (File.Exists(creaturesPath)) f.creatures = JsonUtility.FromJson<CreaturesFile>(File.ReadAllText(creaturesPath));
            return f;
        }

        static ushort[] ReadR16(string path, int n)
        {
            byte[] bytes = File.ReadAllBytes(path);
            if (bytes.Length != n * 2)
            {
                throw new Exception(string.Format("{0}: ожидалось {1} байт, а их {2}. Пересоберите npm run terrain.", Path.GetFileName(path), n * 2, bytes.Length));
            }
            ushort[] v = new ushort[n];
            for (int i = 0; i < n; i++) v[i] = (ushort)(bytes[i * 2] | (bytes[i * 2 + 1] << 8));
            return v;
        }

        /// <summary>Высота узла в метрах.</summary>
        public float Height(int ix, int iz)
        {
            return heights[ix + iz * terrain.resolution] / 65535f * terrain.heightScale;
        }

        /// <summary>
        /// Высота земли в метрах под точкой (x — на восток, z — на юг от центра карты, как в props.json):
        /// билинейно по карте высот, за краем — высота края.
        /// </summary>
        public float GroundHeight(float x, float z)
        {
            int res = terrain.resolution;
            float half = terrain.size / 2f;
            float gx = Mathf.Clamp((x + half) / terrain.cellSize, 0f, res - 1.001f);
            float gz = Mathf.Clamp((z + half) / terrain.cellSize, 0f, res - 1.001f);
            int x0 = (int)gx;
            int z0 = (int)gz;
            float fx = gx - x0;
            float fz = gz - z0;
            float h0 = Mathf.Lerp(heights[x0 + z0 * res], heights[x0 + 1 + z0 * res], fx);
            float h1 = Mathf.Lerp(heights[x0 + (z0 + 1) * res], heights[x0 + 1 + (z0 + 1) * res], fx);
            return Mathf.Lerp(h0, h1, fz) / 65535f * terrain.heightScale;
        }

        /// <summary>Уровень воды узла в метрах или NaN, если там суша.</summary>
        public float Water(int ix, int iz)
        {
            ushort w = water[ix + iz * terrain.resolution];
            return w == 0 ? float.NaN : w / 65535f * terrain.heightScale;
        }

        /// <summary>Цвет из "#rrggbb" (sRGB, как в data/*.json).</summary>
        public static Color ParseColor(string hex)
        {
            Color c;
            return ColorUtility.TryParseHtmlString(hex, out c) ? c : Color.magenta;
        }
    }
}
