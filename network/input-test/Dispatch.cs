using System;
using System.Reflection;
using System.Runtime.InteropServices;
using StaticVoid;
using UnityEngine;

class Dispatch
{
    [DllImport("libbridge.so")] static extern int moves();
    [DllImport("libbridge.so")] static extern int last_x();
    [DllImport("libbridge.so")] static extern int last_y();
    static readonly StaticVoidFirstPerson player = new StaticVoidFirstPerson();
    static int failures;

    static void Call(string method) =>
        typeof(StaticVoidFirstPerson).GetMethod(method,BindingFlags.NonPublic|BindingFlags.Instance)
            .Invoke(player,null);

    static void Frame(string label,int local=0,int dx=0,int dy=0,int yaw=0,float advance=1)
    {
        int before = moves(), prior = CharacterController.moves;
        Time.time += advance;
        player.transform.localEulerAngles = new Vector3(0,yaw,0);
        Call("Update");
        bool send = dx!=0 || dy!=0;
        if (moves()-before != (send ? 1 : 0) || CharacterController.moves-prior != local ||
            (send && (last_x()!=dx || last_y()!=dy)))
        {
            failures++;
            Console.WriteLine("FAIL "+label+": intents="+(moves()-before)+" local="+(CharacterController.moves-prior));
        }
        else Console.WriteLine("PASS "+label);
    }

    static void Main()
    {
        Call("Awake");
        Frame("offline preview",local:1);
        var session = player.session = new StaticVoidRoomSession();
        Frame("unconfigured session",local:1);
        session.ConnectSolo();
        Frame("Solo pending");
        session.StaticVoidSession_OnConnected("{}");
        if (!string.IsNullOrEmpty(session.databaseUri)) throw new Exception("unexpected Solo URI");
        Frame("Solo W",dy:1);
        Frame("Solo rate limit",advance:.02f);
        Frame("Solo turn W",dx:1,yaw:90);
        Input.vertical=0;
        Frame("Solo idle");
        Input.vertical=1;
        session.Disconnect();
        Frame("Solo disconnected");
        session.ConnectSolo();
        session.StaticVoidSession_OnConnected("{}");
        Frame("Solo reconnect",dy:-1,yaw:180);
        foreach (var uri in new[]{"wss://host.invalid","ws://192.168.1.2:3000"}) {
            session = player.session = new StaticVoidRoomSession {databaseUri=uri};
            Frame(uri+" pending");
            // Simulate an admitted transport callback, not address validation.
            session.StaticVoidSession_OnConnected("{}");
            Input.mouseY = 3;
            Frame(uri+" connected",dx:-1,yaw:270);
            if (player.transform.localEulerAngles.x == 0) throw new Exception("missing pitch");
            Input.mouseY = 0;
            player.ResetNetworkInput();
            Frame(uri+" fresh input",dy:1,advance:.01f);
            if (player.transform.localEulerAngles.x != 0) throw new Exception("inherited pitch");
            session.Disconnect();
            Frame(uri+" disconnected");
        }
        Environment.ExitCode = failures == 0 ? 0 : 1;
    }
}
