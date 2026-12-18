// Меню OpenFW → «Добавить героя на старт»: ставит в долину героя-капсулу (CharacterController по правилам
// ходьбы из ValleyData) на точку start и вешает на главную камеру HeroCamera. Play — и можно гулять.
// Заодно ставит игру на ядре C# (объект Game: GameWorld, EnemyViews, AllyViews, SpellLook, пятна магии GroundSpots)
// и героя (HeroMagic — каст, HeroWarrior — оружие и защита, RageView — ярость, GameHud): враги, слоты, приёмы, HUD. Ядро читает таблицы, которые импорт кладёт в StreamingAssets.
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace OpenFW.Import
{
    public static class HeroSetup
    {
        const string Title = "Герой";
        // Рост героя-заглушки и высота ступеньки, на которую он шагает не глядя на уклон.
        const float HeroHeight = 1.8f;
        const float StepOffset = 0.3f;

        [MenuItem("OpenFW/Добавить героя на старт", false, 20)]
        static void AddHero()
        {
            ValleyRoot valley = Object.FindAnyObjectByType<ValleyRoot>();
            if (valley == null || valley.data == null)
            {
                EditorUtility.DisplayDialog(Title, "В сцене нет долины. Сначала OpenFW → Импорт долины…", "Понятно");
                return;
            }
            AreaPoint start = null;
            // В 6000.7 вариант с порядком сортировки устарел; без сортировки — тот же результат.
#if UNITY_6000_7_OR_NEWER
            AreaPoint[] points = Object.FindObjectsByType<AreaPoint>();
#else
            AreaPoint[] points = Object.FindObjectsByType<AreaPoint>(FindObjectsSortMode.None);
#endif
            foreach (AreaPoint p in points)
            {
                if (p.kind == "start") start = p;
            }
            if (start == null)
            {
                EditorUtility.DisplayDialog(Title, "В долине нет точки start (data/area.json → points).", "Понятно");
                return;
            }

            HeroController old = Object.FindAnyObjectByType<HeroController>();
            if (old != null) Undo.DestroyObjectImmediate(old.gameObject);
            Game.GameWorld oldGame = Object.FindAnyObjectByType<Game.GameWorld>();
            if (oldGame != null) Undo.DestroyObjectImmediate(oldGame.gameObject);

            GameObject hero = CreateHero(valley);
            hero.transform.position = start.transform.position + Vector3.up * 0.1f;
            Undo.RegisterCreatedObjectUndo(hero, Title);

            GameObject game = new GameObject("Game");
            Game.GameWorld world = game.AddComponent<Game.GameWorld>();
            world.valley = valley;
            world.hero = hero.GetComponent<HeroController>();
            game.AddComponent<Game.EnemyViews>().game = world;
            game.AddComponent<Game.AllyViews>().game = world;
            var spots = new GameObject("Magic spots");
            spots.transform.SetParent(game.transform, false);
            spots.AddComponent<Game.GroundSpots>().game = world;
            Game.SpellLook look = game.AddComponent<Game.SpellLook>();
            Undo.RegisterCreatedObjectUndo(game, Title);
            hero.GetComponent<HeroController>().game = world;
            Game.HeroMagic magic = hero.AddComponent<Game.HeroMagic>();
            magic.game = world;
            magic.look = look;
            hero.AddComponent<Game.HeroWarrior>();
            hero.AddComponent<Game.RageView>();
            hero.AddComponent<Game.Grimoire>().panelSettings = GamePanel.Get();
            hero.AddComponent<Game.GameHud>();
            if (!System.IO.Directory.Exists(Game.GameWorld.DataDir))
            {
                Debug.LogWarning("OpenFW: нет таблиц игры в " + GameDataSync.Target + " — переимпортируйте долину (OpenFW → Импорт долины…), иначе в Play будет только прогулка.");
            }

            Camera cam = Camera.main;
            if (cam == null)
            {
                GameObject go = new GameObject("Main Camera");
                go.tag = "MainCamera";
                cam = go.AddComponent<Camera>();
                go.AddComponent<AudioListener>();
                Undo.RegisterCreatedObjectUndo(go, Title);
            }
            HeroCamera follow = cam.GetComponent<HeroCamera>();
            if (follow == null) follow = Undo.AddComponent<HeroCamera>(cam.gameObject);
            follow.target = hero.transform;
            Undo.RecordObject(cam, Title);
            follow.FitFarClip(); // новая камера — с дальностью 1000 м, а дымка в мире 2 км кончается дальше
            follow.Place();

            Selection.activeGameObject = hero;
            EditorSceneManager.MarkSceneDirty(hero.scene);
        }

        static GameObject CreateHero(ValleyRoot valley)
        {
            ValleyData d = valley.data;
            GameObject hero = new GameObject("Hero");
            CharacterController cc = hero.AddComponent<CharacterController>();
            cc.height = HeroHeight;
            cc.radius = d.heroRadius;
            cc.center = new Vector3(0f, HeroHeight / 2f, 0f);
            cc.slopeLimit = d.walkSlope;
            cc.stepOffset = StepOffset;
            HeroController control = hero.AddComponent<HeroController>();
            control.valley = valley;
            hero.AddComponent<HeroHud>();

            // Тело — капсула, «нос» — кубик спереди, чтобы видеть, куда герой смотрит.
            Part(PrimitiveType.Capsule, hero.transform, new Vector3(0f, HeroHeight / 2f, 0f), new Vector3(d.heroRadius * 2f, HeroHeight / 2f, d.heroRadius * 2f));
            Part(PrimitiveType.Cube, hero.transform, new Vector3(0f, HeroHeight * 0.8f, d.heroRadius), Vector3.one * 0.15f);
            return hero;
        }

        static void Part(PrimitiveType type, Transform parent, Vector3 pos, Vector3 scale)
        {
            GameObject g = GameObject.CreatePrimitive(type);
            Object.DestroyImmediate(g.GetComponent<Collider>()); // сталкивается CharacterController, а не фигуры
            g.transform.SetParent(parent, false);
            g.transform.localPosition = pos;
            g.transform.localScale = scale;
        }
    }
}
