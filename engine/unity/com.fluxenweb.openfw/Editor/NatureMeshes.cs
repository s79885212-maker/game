// Модели природы (art/models/nature, npm run models) в Unity — со светотенью в цвете вершин и листвой из атласа.
//
// Встроенный импорт OBJ теряет цвет вершин («v x y z r g b»), а на нём держится вид в стиле Genshin: «облачная»
// светотень кроны, мох и тёплые/холодные грани камней. Поэтому OBJ природы читается сам (Runtime/Core/World/ObjModel.cs)
// и становится Mesh с двумя подмешами: 0 — кора, камень, трава (непрозрачное), 1 — листва (вырез по альфе, ветер).
// Материалов два на весь лес: OpenFW/ToonNature без текстуры и с атласом листвы. Нет шейдера (не URP) —
// стандартный Lit, листва без ветра.
// Не проверено в Unity на момент написания: собрано на заглушках UnityEngine.
using System.Collections.Generic;
using System.IO;
using OpenFW.World;
using UnityEditor;
using UnityEngine;
using UnityEngine.Rendering;

namespace OpenFW.Import
{
    public class NatureMeshes
    {
        readonly Dictionary<string, Material> materials = new Dictionary<string, Material>();

        // Сетка уже построенной модели: второе обращение не пересоздаёт ассет (на первый ссылаются префабы).
        readonly Dictionary<string, Mesh> meshes = new Dictionary<string, Mesh>();

        /// <summary>
        /// Модель из Assets/OpenFW/Models/&lt;file&gt;.obj (file — "nature/oak_a_lod0") → новый объект с MeshFilter и MeshRenderer
        /// или null, если файла нет. Mesh сохраняется в Generated/Meshes.
        /// </summary>
        public GameObject Build(string file)
        {
            string objPath = Path.Combine(Path.GetDirectoryName(Application.dataPath), ModelLibrary.Root, file + ".obj");
            if (!File.Exists(objPath)) return null;
            string mtlPath = Path.ChangeExtension(objPath, ".mtl");
            ObjModel m = ObjModel.Parse(File.ReadAllText(objPath), File.Exists(mtlPath) ? File.ReadAllText(mtlPath) : "");

            int n = m.VertexCount;
            var pos = new Vector3[n];
            var nor = new Vector3[n];
            var uv = new Vector2[n];
            var col = new Color[n];
            for (int i = 0; i < n; i++)
            {
                // OBJ из toObj — правая система (лицо на +z), Unity — левая: x зеркалится, порядок вершин треугольника меняется.
                pos[i] = new Vector3(-m.Position[i * 3], m.Position[i * 3 + 1], m.Position[i * 3 + 2]);
                nor[i] = new Vector3(-m.Normal[i * 3], m.Normal[i * 3 + 1], m.Normal[i * 3 + 2]);
                uv[i] = new Vector2(m.Uv[i * 2], m.Uv[i * 2 + 1]);
                // Цвет вершины — линейный: шейдер берёт его как есть, без перевода из sRGB.
                col[i] = new Color(Mathf.GammaToLinearSpace(m.Color[i * 3]), Mathf.GammaToLinearSpace(m.Color[i * 3 + 1]), Mathf.GammaToLinearSpace(m.Color[i * 3 + 2]), 1f);
            }
            Mesh mesh = new Mesh { indexFormat = n > 65535 ? IndexFormat.UInt32 : IndexFormat.UInt16 };
            mesh.vertices = pos;
            mesh.normals = nor;
            mesh.uv = uv;
            mesh.colors = col;
            bool leaves = m.Foliage.Count > 0;
            mesh.subMeshCount = leaves ? 2 : 1;
            mesh.SetTriangles(Flip(m.Solid), 0);
            if (leaves) mesh.SetTriangles(Flip(m.Foliage), 1);
            mesh.RecalculateBounds();
            if (meshes.TryGetValue(file, out Mesh saved))
            {
                Object.DestroyImmediate(mesh);
                mesh = saved;
            }
            else mesh = meshes[file] = GeneratedAssets.Save(mesh, "Meshes", "nature_" + file.Replace('/', '_'));

            GameObject go = new GameObject(Path.GetFileName(file));
            go.AddComponent<MeshFilter>().sharedMesh = mesh;
            MeshRenderer r = go.AddComponent<MeshRenderer>();
            r.sharedMaterials = leaves
                ? new[] { Solid(), Foliage(Path.GetDirectoryName(file), m.Texture) }
                : new[] { Solid() };
            return go;
        }

        static int[] Flip(List<int> tris)
        {
            int[] t = tris.ToArray();
            for (int k = 0; k < t.Length; k += 3) (t[k + 1], t[k + 2]) = (t[k + 2], t[k + 1]);
            return t;
        }

        Material Solid()
        {
            if (materials.TryGetValue("solid", out Material m)) return m;
            m = NatureMaterial(false, null);
            return materials["solid"] = GeneratedAssets.Save(m, "Materials", "nature_solid");
        }

        Material Foliage(string folder, string texture)
        {
            string key = "foliage_" + texture;
            if (materials.TryGetValue(key, out Material m)) return m;
            Texture2D atlas = texture == null ? null : AssetDatabase.LoadAssetAtPath<Texture2D>(ModelLibrary.Root + "/" + folder + "/" + texture);
            m = NatureMaterial(true, atlas);
            return materials[key] = GeneratedAssets.Save(m, "Materials", "nature_foliage");
        }

        static Material NatureMaterial(bool foliage, Texture2D atlas)
        {
            Shader s = Shader.Find("OpenFW/ToonNature");
            if (s == null)
            {
                // Не URP: стандартный материал с вырезом — без ветра и цвета вершин, но листья не квадратами.
                Material lit = PipelineMaterials.Lit(foliage ? new Color(0.36f, 0.59f, 0.27f) : new Color(0.45f, 0.36f, 0.26f), 0f);
                if (foliage && atlas != null)
                {
                    lit.mainTexture = atlas;
                    if (lit.HasProperty("_BaseMap")) lit.SetTexture("_BaseMap", atlas);
                    lit.SetFloat("_AlphaClip", 1f);
                    lit.SetFloat("_Cutoff", 0.5f);
                    lit.EnableKeyword("_ALPHATEST_ON");
                }
                return lit;
            }
            Material m = new Material(s) { enableInstancing = true };
            if (foliage)
            {
                if (atlas != null) m.SetTexture("_BaseMap", atlas);
                m.SetFloat("_AlphaClip", 1f);
                m.EnableKeyword("_ALPHATEST_ON");
                m.SetFloat("_Sway", 0.18f);
                m.SetFloat("_Translucency", 0.35f);
                m.renderQueue = (int)RenderQueue.AlphaTest;
            }
            return m;
        }
    }
}
