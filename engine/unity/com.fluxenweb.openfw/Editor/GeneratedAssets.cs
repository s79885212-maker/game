// Папка, куда импорт складывает созданное: Assets/OpenFW/Generated. Её содержимое пересоздаётся
// при каждом импорте — руками там ничего не правится (правится data/*.json → npm run terrain → импорт).
//
// Ссылки не рвутся: ValleyData перезаписывается на месте, префабы — тоже (SaveAsPrefabAsset сохраняет
// GUID), поэтому свои скрипты и сцены можно смело ссылать на них.
using UnityEditor;
using UnityEngine;

namespace OpenFW.Import
{
    public static class GeneratedAssets
    {
        public const string Root = "Assets/OpenFW/Generated";

        /// <summary>Подпапки, которые чистятся целиком: в них только то, на что ссылаются префабы и сцена долины.</summary>
        static readonly string[] Disposable = { "Layers", "Materials", "Meshes" };

        public static string Folder(string sub)
        {
            return sub == null ? Root : Root + "/" + sub;
        }

        /// <summary>Создаёт папки и очищает одноразовые подпапки.</summary>
        public static void Prepare()
        {
            Ensure("Assets", "OpenFW");
            Ensure("Assets/OpenFW", "Generated");
            // Старую землю — до очистки материалов: иначе при её загрузке (Save → LoadAssetAtPath) подтягиваются
            // старые префабы деревьев с уже удалёнными материалами, остаются в памяти без материалов,
            // и Terrain после переимпорта не рисует ни одного дерева («couldn't be instanced… materials is missing»).
            string terrain = Root + "/Terrain.asset";
            if (AssetDatabase.LoadMainAssetAtPath(terrain) != null) AssetDatabase.DeleteAsset(terrain);
            foreach (string sub in Disposable)
            {
                if (AssetDatabase.IsValidFolder(Folder(sub))) AssetDatabase.DeleteAsset(Folder(sub));
                Ensure(Root, sub);
            }
            Ensure(Root, "Props");
            Ensure(Root, "Summons");
            Ensure(Root, "Creatures");
        }

        /// <summary>Подпапка внутри Generated/sub (клипы одного зверя); возвращает путь для Save.</summary>
        public static string Sub(string sub, string name)
        {
            Ensure(Folder(sub), name);
            return sub + "/" + name;
        }

        static void Ensure(string parent, string name)
        {
            if (!AssetDatabase.IsValidFolder(parent + "/" + name)) AssetDatabase.CreateFolder(parent, name);
        }

        /// <summary>
        /// Сохраняет объект ассетом в Generated/sub (sub = null — в корень) и возвращает сохранённый.
        /// ScriptableObject (ValleyData) перезаписывается на месте — его GUID не меняется.
        /// </summary>
        public static T Save<T>(T obj, string sub, string name) where T : Object
        {
            string path = Folder(sub) + "/" + name + Extension(obj);
            obj.name = name;
            T existing = AssetDatabase.LoadAssetAtPath<T>(path);
            if (existing != null && obj is ScriptableObject)
            {
                EditorUtility.CopySerialized(obj, existing);
                Object.DestroyImmediate(obj);
                EditorUtility.SetDirty(existing);
                return existing;
            }
            if (AssetDatabase.LoadMainAssetAtPath(path) != null) AssetDatabase.DeleteAsset(path);
            AssetDatabase.CreateAsset(obj, path);
            return obj;
        }

        static string Extension(Object obj)
        {
            if (obj is Material) return ".mat";
            if (obj is AnimationClip) return ".anim";
            if (obj is TerrainLayer) return ".terrainlayer";
            return ".asset";
        }
    }
}
