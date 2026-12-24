// The off hand while an item is used (Runtime/UseMotion.cs), stepped without
// Unity as the server's rows would drive it. Exit code 1 on failure.
using System;
using StaticVoid;

static class UseMotionCheck
{
    static int failures;
    static void Expect(bool ok, string what)
    {
        if (ok) return;
        failures++;
        Console.Error.WriteLine("FAIL " + what);
    }

    const float Length = 1, Marker = .6f;
    static void Run(UseMotion use, float seconds, int frames = 60, Action each = null)
    {
        for (int i = 0; i < Math.Max(1, (int)Math.Round(seconds * frames)); i++) { use.Step(1f / frames); each?.Invoke(); }
    }

    static int Main()
    {
        foreach (var frames in new[] { 20, 60, 144 })
            foreach (var motion in new[] { UseMotion.Drink, UseMotion.Read, UseMotion.Throw, UseMotion.Place })
            {
                var at = motion + " at " + frames + " a second: ";
                var use = new UseMotion();
                Expect(!use.Holding && use.Weight == 0, at + "nothing to begin with");

                // With a cast: up to the moment of use as it ends, and back over the recovery.
                use.Begin(motion, "flask", Length, Marker, .8f);
                float last = 0;
                Run(use, .4f, frames, () => { Expect(use.ClipTime >= last, at + "the clip runs back"); last = use.ClipTime; });
                Expect(use.Holding && use.Item == "flask" && use.Weight == 1, at + "the item isn't in the hand half way");
                Expect(Math.Abs(use.ClipTime - Marker / 2) < .06f, at + "half the cast isn't half the way");
                Run(use, .4f, frames);
                Expect(use.Holding && Math.Abs(use.ClipTime - Marker) < .06f, at + "not there as the cast ends");
                // The answer that it took effect comes a little late.
                Run(use, .1f, frames);
                Expect(use.Holding && use.ClipTime == Marker, at + "goes on before the server says so");
                use.Used(motion, "flask", Length, Marker, 1);
                Run(use, .2f, frames);
                Expect(use.Active && use.ClipTime > Marker, at + "stays put after its use");
                Expect(use.Holding == !UseMotion.Leaves(motion), at + (UseMotion.Leaves(motion) ? "still in the hand once gone" : "out of the hand before it is lowered"));
                Run(use, .9f, frames);
                Expect(!use.Active && use.Weight == 0 && !use.Holding, at + "the hand isn't back when the recovery is over");

                // Without one: seen in the hand first all the same.
                int seen = 0;
                use.Used(motion, "knife", Length, Marker, .5f);
                Run(use, .15f, frames, () => { if (use.Holding) seen++; });
                Expect(seen > 0, at + "with no cast it is never seen in the hand");
                Run(use, .4f, frames);
                Expect(!use.Active, at + "with no cast the hand isn't back in time");

                // Broken off: let go at once, and nothing left behind.
                use.Begin(motion, "flask", Length, Marker, 1);
                Run(use, .5f, frames);
                use.End();
                Run(use, .2f, frames);
                Expect(!use.Active && !use.Holding && use.Weight == 0, at + "broken off, and still up");

                // Broken off and begun again before the hand was down.
                use.Begin(motion, "flask", Length, Marker, 1);
                Run(use, .5f, frames);
                use.End();
                Run(use, .05f, frames);
                use.Begin(motion, "scroll", Length, Marker, .5f);
                Run(use, .3f, frames);
                Expect(use.Holding && use.Item == "scroll", at + "the next one after a break isn't shown");

                // The word of how it ended never comes.
                Run(use, 3, frames);
                Expect(!use.Active, at + "held up for ever");
            }

        // A quick one after another: never a frame with the arm dropped between.
        var quick = new UseMotion();
        quick.Used(UseMotion.Throw, "dart", Length, Marker, .5f);
        Run(quick, .2f);
        float low = 1;
        quick.Used(UseMotion.Throw, "dart", Length, Marker, .5f);
        Run(quick, .05f, 60, () => low = Math.Min(low, quick.Weight));
        Expect(low > .9f && quick.ClipTime < Marker, "the second of two throws doesn't start over from the raised arm");

        Expect(UseMotion.State("drink") == "useDrink" && UseMotion.State("") == "" && UseMotion.State(null) == "", "a clip's name");
        if (failures > 0) return 1;
        Console.WriteLine("PASS use motion: the item in the off hand from its cast to its use and back, thrown and put down ones gone as they are used, no cast, broken off, a lost answer");
        return 0;
    }
}
