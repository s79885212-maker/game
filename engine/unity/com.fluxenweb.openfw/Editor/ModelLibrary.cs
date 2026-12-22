// 3D-модели видов объектов (поле model в data/props.json).
//
// Модели живут в репозитории игры, в art/models (через Git LFS). Unity видит только файлы внутри
// проекта, поэтому импорт долины копирует эту папку в Assets/OpenFW/Models — только новые и
// изменённые файлы. Копию руками не правят: правят art/models в репозитории и переимпортируют.
//
// Папка Models не чистится вместе с Generated: модели тяжёлые, а их GUID нужны префабам.
using System.Collections.Generic;
using System.IO;
using UnityEditor;
using UnityEngine;

namespace OpenFW.Import
{
    public class ModelLibrary
    {
        public const string Root = "Assets/OpenFW/Models";

        readonly string source;
        readonly Dictionary<string, GameObject> loaded = new Dictionary<string, GameObject>();

        /// <summary>source — папка art/models на диске (может не существовать: тогда моделей нет).</summary>
        public ModelLibrary(string source)
        {
            this.source = source;
        }

        /// <summary>Копирует новые и изменённые файлы из art/models в Assets/OpenFW/Models. Возвращает число скопированных.</summary>
        public int Sync()
        {
            if (string.IsNullOrEmpty(source) || !Directory.Exists(source)) return 0;
            string target = Path.Combine(ProjectRoot(), Root);
            int copied = DropOldGlb(target);
            foreach (string file in Directory.GetFiles(source, "*", SearchOption.AllDirectories))
            {
                string name = Path.GetFileName(file);
                if (name.StartsWith(".") || name.EndsWith(".meta") || name.EndsWith(".md")) continue; // .DS_Store, описания; свои .meta Unity сделает сама
                string rel = file.Substring(source.Length).TrimStart('/', '\\');
                if (IsExtraGlb(rel)) continue;
                string dst = Path.Combine(target, rel);
                if (Same(file, dst)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(dst));
                File.Copy(file, dst, true);
                copied++;
            }
            if (copied > 0) AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            return copied;
        }

        /// <summary>Модель по пути из поля model ("nature/pine.fbx") или null, если файла нет.</summary>
        public GameObject Get(string model)
        {
            if (string.IsNullOrEmpty(model)) return null;
            GameObject asset;
            if (loaded.TryGetValue(model, out asset)) return asset;
            asset = AssetDatabase.LoadAssetAtPath<GameObject>(Root + "/" + model);
            loaded[model] = asset;
            return asset;
        }

        /// <summary>
        /// .glb нужны Unity только у призванных (summons/) и зверей (creatures/) — у них скелет и клипы; остальные — для песочницы, рядом лежит .obj или .fbx.
        /// Без этого glTFast стал бы разбирать сотни лишних моделей.
        /// </summary>
        static bool IsExtraGlb(string rel)
        {
            string path = rel.Replace('\\', '/');
            return path.EndsWith(".glb") && !path.StartsWith("summons/") && !path.StartsWith("creatures/");
        }

        /// <summary>Убирает лишние .glb, скопированные прежними импортами (исходники в art/models не трогает).</summary>
        static int DropOldGlb(string target)
        {
            if (!Directory.Exists(target)) return 0;
            int dropped = 0;
            foreach (string file in Directory.GetFiles(target, "*.glb", SearchOption.AllDirectories))
            {
                if (!IsExtraGlb(file.Substring(target.Length).TrimStart('/', '\\'))) continue;
                File.Delete(file);
                if (File.Exists(file + ".meta")) File.Delete(file + ".meta");
                dropped++;
            }
            return dropped;
        }

        static bool Same(string a, string b)
        {
            if (!File.Exists(b)) return false;
            FileInfo fa = new FileInfo(a);
            FileInfo fb = new FileInfo(b);
            return fa.Length == fb.Length && fa.LastWriteTimeUtc <= fb.LastWriteTimeUtc;
        }

        static string ProjectRoot()
        {
            return Path.GetDirectoryName(Application.dataPath);
        }
    }
}
