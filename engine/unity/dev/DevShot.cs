// Снимки долины без окна редактора — чтобы проверять вид (шейдеры, цвета из look.json) из терминала.
// Не входит в пакет: скопируйте в Assets/Editor/ тестового проекта Unity (URP, пакет подключён).
//
// Запуск (≈20 с, без -nographics — иначе не рисует):
//   Unity -batchmode -quit -projectPath <проект> -executeMethod DevShot.Run -logFile <лог> \
//         -openfwTerrain <репозиторий>/build/terrain -openfwShots <папка для png>
// В логе в конце — «DEVSHOT done». Кадры: overview, start, village, river, meadow_low, edge (1280×720).
using System;
using System.IO;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using Object = UnityEngine.Object;

public static class DevShot
{
    public static void Run()
    {
        string terrain = Arg("-openfwTerrain");
        string outDir = Arg("-openfwShots");
        if (terrain == null || outDir == null) { Debug.LogError("DEVSHOT нужны -openfwTerrain и -openfwShots"); return; }
        Directory.CreateDirectory(outDir);

        EditorSettings.asyncShaderCompilation = false; // иначе первые кадры — голубые заглушки шейдеров
        EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects, NewSceneMode.Single);
        // Сборка OpenFW.Editor не подключается к Assets сама (autoReferenced: false) — вызываем через отражение.
        Type.GetType("OpenFW.Import.ValleyImporter, OpenFW.Editor").GetMethod("Import").Invoke(null, new object[] { terrain });

        Terrain t = Terrain.activeTerrain;
        Shot(outDir, "overview", new Vector3(0, 150, -215), new Vector3(0, 20, 20));
        Shot(outDir, "start", Eye("start", t, new Vector3(-6, 2.2f, -9)), PointPos("start") + new Vector3(10, 1.5f, 30));
        Shot(outDir, "village", Eye("elder", t, new Vector3(-10, 14, -40)), PointPos("elder") + Vector3.up * 1.5f);
        Shot(outDir, "river", Eye("p1_bridge", t, new Vector3(14, 5, -14)), PointPos("p1_bridge") + Vector3.up * 1.5f);
        Shot(outDir, "meadow_low", Eye("training", t, new Vector3(4, 1.6f, -6)), PointPos("training") + new Vector3(0, 2.5f, 30));
        Shot(outDir, "edge", new Vector3(150, 90, 150), new Vector3(400, 120, 400));
        Debug.Log("DEVSHOT done");
    }

    static string Arg(string name)
    {
        string[] a = Environment.GetCommandLineArgs();
        for (int i = 0; i < a.Length - 1; i++) if (a[i] == name) return a[i + 1];
        return null;
    }

    static Vector3 PointPos(string id)
    {
        foreach (OpenFW.AreaPoint p in Object.FindObjectsByType<OpenFW.AreaPoint>())
            if (p.id == id) return p.transform.position;
        Debug.LogWarning("DEVSHOT нет точки " + id);
        return Vector3.zero;
    }

    // Камера у точки со смещением, но не ниже земли.
    static Vector3 Eye(string id, Terrain t, Vector3 off)
    {
        Vector3 p = PointPos(id) + off;
        p.y = Mathf.Max(p.y, t.SampleHeight(p) + t.transform.position.y + off.y);
        return p;
    }

    static void Shot(string dir, string name, Vector3 eye, Vector3 at)
    {
        GameObject go = new GameObject("ShotCam");
        Camera cam = go.AddComponent<Camera>();
        cam.fieldOfView = 55;
        cam.nearClipPlane = 0.2f;
        cam.farClipPlane = 1500;
        go.transform.position = eye;
        go.transform.LookAt(at);
        RenderTexture rt = new RenderTexture(1280, 720, 24, RenderTextureFormat.ARGB32);
        rt.antiAliasing = 4;
        cam.targetTexture = rt;
        cam.Render();
        cam.Render(); // второй кадр — трава успевает собрать квадраты вокруг камеры
        RenderTexture.active = rt;
        Texture2D tex = new Texture2D(1280, 720, TextureFormat.RGB24, false);
        tex.ReadPixels(new Rect(0, 0, 1280, 720), 0, 0);
        tex.Apply();
        File.WriteAllBytes(Path.Combine(dir, name + ".png"), tex.EncodeToPNG());
        RenderTexture.active = null;
        cam.targetTexture = null;
        Object.DestroyImmediate(rt);
        Object.DestroyImmediate(go);
    }
}
