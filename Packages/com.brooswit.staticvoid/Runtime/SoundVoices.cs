using System.Collections.Generic;
using UnityEngine;

namespace StaticVoid
{
    /// The clips of a game that weren't built in with it: whoever plays such a
    /// game gives them here, by the paths that its sound tables name, before a
    /// session starts. Any other path is looked for in Resources, as ever.
    public static class SoundClips
    {
        static readonly Dictionary<string, AudioClip> given = new Dictionary<string, AudioClip>();

        public static void Give(string path, AudioClip clip) => given[path] = clip;
        internal static AudioClip Given(string path)
        {
            AudioClip clip;
            return given.TryGetValue(path, out clip) ? clip : null;
        }
    }

    /// Plays clips at places in the world, a fixed number at once: what a
    /// character's combat and movement sounds are played with, each with voices
    /// of its own, so a crowd's footsteps never cost a blow its sound.
    internal sealed class SoundVoices
    {
        readonly Transform parent;
        readonly string name;
        // How many at once, before the quietest gives way.
        readonly int most;
        readonly Dictionary<string, AudioClip> clips = new Dictionary<string, AudioClip>();
        readonly List<AudioSource> voices = new List<AudioSource>();
        readonly Dictionary<string, AudioSource> loops = new Dictionary<string, AudioSource>();
        AudioListener ears;

        public SoundVoices(Transform parent, string name, int most)
        {
            this.parent = parent;
            this.name = name;
            this.most = most;
        }

        /// Loads these now: a browser decodes a clip only once it is asked for,
        /// too late for the first one.
        public void Load(string[] paths)
        {
            foreach (var path in paths ?? System.Array.Empty<string>()) Clip(path);
        }

        /// Plays a clip there, unless it is too far away to hear. far: where it
        /// is silent; near: where it is as loud as volume.
        public void Play(string path, Vector3 at, float volume, float near, float far)
        {
            if (!Listening()) return;
            volume = Heard(at, volume, near, far);
            if (volume <= .001f) return;
            var clip = Clip(path);
            var voice = clip != null ? Voice(volume) : null;
            if (voice == null) return;
            Place(voice, at, volume, far);
            voice.clip = clip;
            voice.Play();
        }

        /// Keeps a clip going for as long as it is asked for again each frame, in
        /// a voice of its own by that key; Loops stops the rest.
        public void Loop(string key, string path, Vector3 at, float volume, float near, float far)
        {
            if (!Listening()) return;
            AudioSource voice;
            if (!loops.TryGetValue(key, out voice))
            {
                var clip = Clip(path);
                if (clip == null) return;
                loops.Add(key, voice = Made());
                voice.clip = clip;
                voice.loop = true;
                Place(voice, at, Heard(at, volume, near, far), far);
                voice.Play();
                return;
            }
            Place(voice, at, Heard(at, volume, near, far), far);
        }

        /// Ends every loop but these.
        public void Loops(ICollection<string> kept)
        {
            if (loops.Count == 0) return;
            foreach (var key in new List<string>(loops.Keys))
            {
                if (kept.Contains(key)) continue;
                if (loops[key] != null) Object.Destroy(loops[key].gameObject);
                loops.Remove(key);
            }
        }

        /// Stops all that is heard now.
        public void Quiet()
        {
            foreach (var voice in voices) if (voice != null) voice.Stop();
            Loops(System.Array.Empty<string>());
        }

        /// Stops, and gives the voices back.
        public void Close()
        {
            foreach (var voice in voices) if (voice != null) Object.Destroy(voice.gameObject);
            voices.Clear();
            Loops(System.Array.Empty<string>());
        }

        float Heard(Vector3 at, float volume, float near, float far) =>
            volume * CombatSoundTable.Falloff(Vector3.Distance(ears.transform.position, at), near, far);

        static void Place(AudioSource voice, Vector3 at, float volume, float far)
        {
            voice.transform.position = at;
            voice.volume = volume;
            // The volume above is the falloff: Unity only places it left and right.
            voice.minDistance = Mathf.Max(1, far);
            voice.maxDistance = voice.minDistance + 1;
        }

        // Something to hear with: the scene's own, else the camera.
        bool Listening()
        {
            if (ears != null && ears.isActiveAndEnabled) return true;
            ears = Object.FindAnyObjectByType<AudioListener>();
            if (ears == null && Camera.main != null) ears = Camera.main.gameObject.AddComponent<AudioListener>();
            return ears != null;
        }

        AudioClip Clip(string path)
        {
            AudioClip clip;
            if (clips.TryGetValue(path, out clip)) return clip;
            clip = SoundClips.Given(path);
            if (clip == null) clip = Resources.Load<AudioClip>(path);
            if (clip == null) Debug.LogWarning("Static Void " + name + " sounds: no clip at Resources/" + path);
            clips[path] = clip;
            return clip;
        }

        // A free voice, else the quietest one that this is louder than.
        AudioSource Voice(float volume)
        {
            AudioSource quietest = null;
            foreach (var voice in voices)
            {
                if (!voice.isPlaying) return voice;
                if (quietest == null || voice.volume < quietest.volume) quietest = voice;
            }
            if (voices.Count >= most) return quietest.volume < volume ? quietest : null;
            var made = Made();
            voices.Add(made);
            return made;
        }

        AudioSource Made()
        {
            var made = new GameObject("Static Void " + name + " voice").AddComponent<AudioSource>();
            made.transform.SetParent(parent, false);
            made.playOnAwake = false;
            made.spatialBlend = 1;
            made.dopplerLevel = 0;
            made.rolloffMode = AudioRolloffMode.Linear;
            return made;
        }
    }
}
