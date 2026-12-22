// Меню OpenFW → «Импорт долины…»: собирает долину в открытой сцене из build/terrain/
// (npm run terrain в репозитории игры). Повторный импорт заменяет прежнюю долину целиком.
//
// В сцене появляется объект Valley:
//   Terrain — земля с коллайдером и слоями-поверхностями;
//   Water   — гладь воды (без коллайдера: глубину считает ValleyData.DepthAt);
//   Props   — дома, стены, объекты на точках — объекты сцены по видам (префабы в Assets/OpenFW/Generated/Props);
//             россыпь (лес, кусты, камни) — деревья Terrain, их виды — ScatterProps на Props;
//   Points  — точки области (AreaPoint): старт, NPC, враги, головоломки;
//   Creatures — звери и рои мотыльков (CreatureLife), если в выгрузке есть creatures.json;
//   Settlements — поселения (SettlementInfo) и участки под постройки (LotInfo), если в выгрузке есть settlements.json.
// На самом Valley — ValleyRoot со ссылкой на ValleyData (поверхности, вода, правила ходьбы, квесты).
using System;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace OpenFW.Import
{
    public static class ValleyImporter
    {
        const string DirKey = "OpenFW.ValleyDir";
        const string Title = "Импорт долины";

        [MenuItem("OpenFW/Импорт долины…", false, 1)]
        static void ImportWithDialog()
        {
            string dir = EditorUtility.OpenFolderPanel("Папка build/terrain из репозитория игры", EditorPrefs.GetString(DirKey, ""), "");
            if (string.IsNullOrEmpty(dir)) return;
            EditorPrefs.SetString(DirKey, dir);
            Import(dir);
        }

        [MenuItem("OpenFW/Переимпортировать долину", false, 2)]
        static void Reimport()
        {
            Import(EditorPrefs.GetString(DirKey, ""));
        }

        [MenuItem("OpenFW/Переимпортировать долину", true)]
        static bool CanReimport()
        {
            return !string.IsNullOrEmpty(EditorPrefs.GetString(DirKey, ""));
        }

        /// <summary>Импорт из папки dir. Можно звать из своих скриптов и из командной строки (-executeMethod).</summary>
        public static void Import(string dir)
        {
            ValleyFiles files;
            try
            {
                files = ValleyFiles.Load(dir);
            }
            catch (Exception e)
            {
                EditorUtility.DisplayDialog(Title, e.Message, "Понятно");
                return;
            }

            ValleyRoot old = UnityEngine.Object.FindAnyObjectByType<ValleyRoot>();
            if (old != null && !EditorUtility.DisplayDialog(Title,
                    "В сцене уже есть долина «" + old.name + "». Заменить её новой?\n\nСвои объекты, положенные внутрь неё, пропадут — держите их рядом, а не внутри.",
                    "Заменить", "Отмена"))
            {
                return;
            }

            float started = (float)EditorApplication.timeSinceStartup;
            GameObject root = null;
            try
            {
                Progress("Папки", 0f);
                if (old != null) Undo.DestroyObjectImmediate(old.gameObject);
                GeneratedAssets.Prepare();

                Progress("Данные долины", 0.05f);
                ValleyData data = GeneratedAssets.Save(BuildData(files), null, "ValleyData");

                root = new GameObject("Valley");
                root.AddComponent<ValleyRoot>().data = data;

                Progress("Земля: высоты и поверхности", 0.1f);
                GameObject terrainGo = TerrainBuilder.BuildTerrain(files);
                terrainGo.transform.SetParent(root.transform, true);

                Progress("Вода", 0.4f);
                GameObject waterGo = TerrainBuilder.BuildWater(files);
                waterGo.transform.SetParent(root.transform, false);

                // Вид в духе аниме (data/look.json): только в URP; иначе остаётся простой вид.
                Progress("Вид: земля, вода, трава, горы, небо", 0.45f);
                LookFile look = LookFile.Load(dir);
                string noLook;
                GroundDetail ground = null;
                if (LookBuilder.Available(look, out noLook))
                {
                    ground = GroundDetail.Load(dir, look.grass.radius);
                    LookBuilder.Build(files, look, ground, root, terrainGo.GetComponent<Terrain>(), waterGo, data);
                }
                else
                    Debug.LogWarning("OpenFW: простой вид без cel-shading — " + noLook + ".");

                // Тропинки — ленты поверх земли (data/paths.json); нет файла — тропы остаются цветом земли.
                Progress("Тропинки", 0.5f);
                GameObject pathsGo = PathBuilder.Build(files, ground);
                if (pathsGo != null) pathsGo.transform.SetParent(root.transform, false);

                Progress("Объекты: префабы видов", 0.55f);
                ModelLibrary models = new ModelLibrary(files.modelsDir);
                int copiedModels = models.Sync();
                int copiedData = GameDataSync.Sync(files.dataDir);
                PropBuilder props = new PropBuilder(files.props.draw, models, files.terrain.walk.climbTag);
                props.BuildPrefabs(files.props.kinds);

                Progress("Объекты: расстановка (россыпь — деревьями земли)", 0.7f);
                int skipped;
                props.PlaceInstances(files.props.instances, terrainGo.GetComponent<Terrain>(), out skipped).transform.SetParent(root.transform, false);

                // Мелочь под ногами (data/clutter.json): камешки, цветы, пучки травы — только вокруг камеры.
                ClutterBuilder.Build(files, root, terrainGo.GetComponent<Terrain>(), data, props.Nature);
                if (LookBuilder.Available(look, out noLook)) LookBuilder.ApplyTreeDistance(look, terrainGo.GetComponent<Terrain>());

                // Призванные существа (data/summons.json): модели, материалы, частицы.
                Progress("Призванные существа", 0.85f);
                string summons = SummonBuilder.Build(files.dataDir, models, root);

                // Звери (creatures.json): стада, рои мотыльков, модели волка и болотника.
                Progress("Звери", 0.88f);
                string creatures = CreatureBuilder.Build(files, models, root);

                Progress("Точки", 0.9f);
                PropBuilder.PlacePoints(files.points.points).transform.SetParent(root.transform, false);

                Progress("Поселения и участки", 0.95f);
                int linkedLots;
                GameObject settlements = SettlementBuilder.Build(files, props, out linkedLots);
                if (settlements != null) settlements.transform.SetParent(root.transform, false);
                else Debug.Log("OpenFW: в выгрузке нет settlements.json — поселения и участки не созданы (выгрузка старее поселений).");

                AssetDatabase.SaveAssets();
                Undo.RegisterCreatedObjectUndo(root, Title);
                Selection.activeGameObject = root;
                EditorSceneManager.MarkSceneDirty(root.scene);

                string summary = string.Format(
                    "OpenFW: долина {0} импортирована за {1:0.0} с — {2}×{2} м, объектов {3} (россыпь деревьями земли {6}, объектами сцены {7}), точек {4}, квестов {5}.",
                    files.terrain.area, (float)EditorApplication.timeSinceStartup - started, files.terrain.size,
                    files.props.instances.Length - skipped, files.points.points.Length, files.points.quests.Length,
                    props.ScatterCount, props.ObjectCount);
                if (files.settlements != null)
                {
                    summary += string.Format(" Поселений {0}, участков {1} (свободных под постройку {2}, домов найдено {3}).",
                        files.settlements.settlements.Length, files.settlements.lots.Length, ReservedLots(files.settlements), linkedLots);
                }
                if (copiedModels > 0) summary += " Скопировано файлов моделей: " + copiedModels + ".";
                if (copiedData < 0) summary += " Нет папки data/ рядом с выгрузкой — игра (Play) не запустит бой и магию.";
                else if (copiedData > 0) summary += " Таблиц data/ для игры обновлено: " + copiedData + ".";
                if (props.ModelsUsed > 0) summary += " Видов с 3D-моделью: " + props.ModelsUsed + ".";
                if (summons != null) summary += " " + summons;
                if (creatures != null) summary += " " + creatures;
                if (skipped > 0) summary += " Пропущено объектов неизвестных видов: " + skipped + ".";
                Debug.Log(summary);
            }
            catch (Exception e)
            {
                if (root != null) UnityEngine.Object.DestroyImmediate(root);
                Debug.LogException(e);
                EditorUtility.DisplayDialog(Title, "Импорт не удался: " + e.Message + "\n\nПодробности — в Console.", "Понятно");
            }
            finally
            {
                EditorUtility.ClearProgressBar();
            }
        }

        static int ReservedLots(SettlementsFile s)
        {
            int n = 0;
            foreach (LotMeta l in s.lots) if (l.status == "reserved") n++;
            return n;
        }

        static void Progress(string step, float t)
        {
            EditorUtility.DisplayProgressBar(Title, step, t);
        }

        static ValleyData BuildData(ValleyFiles f)
        {
            TerrainMeta m = f.terrain;
            ValleyData d = ScriptableObject.CreateInstance<ValleyData>();
            d.size = m.size;
            d.resolution = m.resolution;
            d.cellSize = m.cellSize;
            d.heightScale = m.heightScale;
            d.walkSlope = m.walk.slope;
            d.wadeDepth = m.walk.wadeDepth;
            d.walkSpeed = m.walk.speed;
            d.heroRadius = m.walk.heroRadius;
            d.jumpHeight = m.walk.jumpHeight;
            d.gravity = m.walk.gravity;
            d.climbTag = m.walk.climbTag;
            d.climbReach = m.walk.climbReach;
            d.climbSpeed = m.walk.climbSpeed;

            d.surfaces = new SurfaceInfo[m.surfaces.Length];
            foreach (SurfaceMeta s in m.surfaces)
            {
                SurfaceInfo info = new SurfaceInfo();
                info.id = s.id;
                info.name = s.name;
                info.tags = s.tags;
                info.color = ValleyFiles.ParseColor(s.color);
                d.surfaces[s.index] = info;
            }

            QuestMeta[] quests = f.points.quests ?? new QuestMeta[0];
            d.quests = new QuestInfo[quests.Length];
            for (int i = 0; i < quests.Length; i++)
            {
                QuestInfo q = new QuestInfo();
                q.id = quests[i].id;
                q.name = quests[i].name;
                q.steps = quests[i].steps;
                q.note = quests[i].note;
                d.quests[i] = q;
            }

            d.lotUses = SettlementBuilder.Uses(f);
            d.surfaceMap = f.surfaces;
            d.waterMap = f.waterRaw;
            return d;
        }
    }
}
