using UnityEngine;

// Private demo project only. The package does not start a world on import.
static class SurveyEntry
{
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Start()
    {
        // The inspectable snapshot scene is already baked, not a live session.
        if (UnityEngine.SceneManagement.SceneManager.GetActiveScene().path == "Assets/SurveyPreview.unity") return;
        if (Object.FindFirstObjectByType<StaticVoid.Samples.WorldSurvey>() == null)
        {
            var view = new GameObject("Survey").AddComponent<StaticVoid.Samples.WorldSurvey>();
            view.GetComponent<StaticVoid.StreamedWorld>().Configure(Resources.Load<TextAsset>("Tiles"));
            view.GetComponent<StaticVoid.StreamedWorld>().ApplyWindow(Resources.Load<TextAsset>("Frame").text);
        }
    }
}
