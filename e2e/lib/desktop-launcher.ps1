# Starts "node <Script>" on a new Windows desktop, passing this process's stdin, stdout and stderr through, and waits for it.
# The node process and everything it starts are in a job that is ended when this launcher exits, however it exits: nothing is
# left running on a desktop nobody can see.
param([Parameter(Mandatory)][string]$Desktop, [Parameter(Mandatory)][string]$Node, [Parameter(Mandatory)][string]$Script)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class DesktopLauncher {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct STARTUPINFO {
        public int cb; public string lpReserved; public string lpDesktop; public string lpTitle;
        public int dwX, dwY, dwXSize, dwYSize, dwXCountChars, dwYCountChars, dwFillAttribute, dwFlags;
        public short wShowWindow, cbReserved2; public IntPtr lpReserved2, hStdInput, hStdOutput, hStdError;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct PROCESS_INFORMATION { public IntPtr hProcess, hThread; public int dwProcessId, dwThreadId; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr CreateDesktop(string name, IntPtr device, IntPtr devmode, int flags, uint access, IntPtr security);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CreateProcess(string app, StringBuilder commandLine, IntPtr processAttributes, IntPtr threadAttributes, bool inherit, uint flags, IntPtr environment, string directory, ref STARTUPINFO startup, out PROCESS_INFORMATION info);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int which);
    [DllImport("kernel32.dll")] static extern bool SetHandleInformation(IntPtr handle, uint mask, uint flags);
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateJobObject(IntPtr security, string name);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool SetInformationJobObject(IntPtr job, int infoClass, IntPtr info, int length);
    [DllImport("kernel32.dll", SetLastError = true)] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern uint ResumeThread(IntPtr thread);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr handle, uint milliseconds);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr process, out int code);

    public static int Run(string desktop, string node, string script) {
        if (CreateDesktop(desktop, IntPtr.Zero, IntPtr.Zero, 0, 0x10000000, IntPtr.Zero) == IntPtr.Zero) throw new Win32Exception();
        IntPtr job = CreateJobObject(IntPtr.Zero, null);
        if (job == IntPtr.Zero) throw new Win32Exception();
        // JOBOBJECT_EXTENDED_LIMIT_INFORMATION (64-bit): 144 bytes, LimitFlags at 16, 0x2000 = kill on job close.
        IntPtr limits = Marshal.AllocHGlobal(144);
        for (int i = 0; i < 144; i++) Marshal.WriteByte(limits, i, 0);
        Marshal.WriteInt32(limits, 16, 0x2000);
        if (!SetInformationJobObject(job, 9, limits, 144)) throw new Win32Exception();

        var startup = new STARTUPINFO();
        startup.cb = Marshal.SizeOf(typeof(STARTUPINFO));
        startup.lpDesktop = "winsta0\\" + desktop;
        startup.dwFlags = 0x100; // use the standard handles below
        startup.hStdInput = GetStdHandle(-10);
        startup.hStdOutput = GetStdHandle(-11);
        startup.hStdError = GetStdHandle(-12);
        foreach (var handle in new[] { startup.hStdInput, startup.hStdOutput, startup.hStdError }) SetHandleInformation(handle, 1, 1);
        PROCESS_INFORMATION info;
        var commandLine = new StringBuilder("\"" + node + "\" \"" + script + "\"");
        // CREATE_SUSPENDED (so it is in the job before it can start anything) | CREATE_NO_WINDOW
        if (!CreateProcess(null, commandLine, IntPtr.Zero, IntPtr.Zero, true, 0x4 | 0x08000000, IntPtr.Zero, null, ref startup, out info)) throw new Win32Exception();
        if (!AssignProcessToJobObject(job, info.hProcess)) throw new Win32Exception();
        ResumeThread(info.hThread);
        WaitForSingleObject(info.hProcess, 0xFFFFFFFF);
        int code;
        GetExitCodeProcess(info.hProcess, out code);
        return code;
    }
}
'@
exit [DesktopLauncher]::Run($Desktop, $Node, $Script)
