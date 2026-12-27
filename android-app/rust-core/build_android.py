#!/usr/bin/env python3
"""Portable builder for Epos-RE Rust JNI libraries (arm64-v8a & armeabi-v7a).

Works on Linux (GitHub Actions), macOS, and Windows with zero hardcoded paths.
Modes:
  - auto (default): prefers Rust's bundled rust-lld with minimal Android stub
    libraries (matches prebuilt libepos_core.so without requiring an NDK install);
    falls back to Android NDK clang if rust-lld is unavailable.
  - stubs: links via rust-lld + generated DT_NEEDED stub shared objects.
  - ndk: links via Android NDK clang (ANDROID_NDK_HOME / ANDROID_NDK_ROOT /
    NDK_HOME or highest version under ANDROID_HOME/ndk or ANDROID_SDK_ROOT/ndk).
"""

import argparse
import os
import platform
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import List, Optional, Tuple

ROOT = Path(__file__).resolve().parent
ANDROID_APP = ROOT.parent
DEFAULT_JNILIBS = ANDROID_APP / "app" / "src" / "main" / "jniLibs"
SRC_RS = ROOT / "src" / "lib.rs"

# (rust_target, android_abi, lld_emulation, ndk_clang_prefix)
TARGETS: List[Tuple[str, str, str, str]] = [
    ("aarch64-linux-android", "arm64-v8a", "aarch64linux", "aarch64-linux-android"),
    ("armv7-linux-androideabi", "armeabi-v7a", "armelf_linux_eabi", "armv7a-linux-androideabi"),
]


def _exe_suffix() -> str:
    return ".exe" if os.name == "nt" else ""


def _build_env() -> dict:
    env = os.environ.copy()
    return env


def _find_rustc(env: dict) -> str:
    found = shutil.which("rustc", path=env.get("PATH"))
    if found:
        return found
    cargo_home = env.get("CARGO_HOME")
    if cargo_home:
        candidate = Path(cargo_home) / "bin" / f"rustc{_exe_suffix()}"
        if candidate.is_file():
            return str(candidate)
    default_cargo = Path.home() / ".cargo" / "bin" / f"rustc{_exe_suffix()}"
    if default_cargo.is_file():
        return str(default_cargo)
    raise RuntimeError("rustc not found on PATH (or CARGO_HOME/bin). Install Rust with rustup.")


def _rustc_sysroot(rustc: str, env: dict) -> Path:
    r = subprocess.run([rustc, "--print", "sysroot"], capture_output=True, text=True, env=env, check=True)
    return Path(r.stdout.strip())


def _rustc_host_triple(rustc: str, env: dict) -> str:
    r = subprocess.run([rustc, "-vV"], capture_output=True, text=True, env=env, check=True)
    for line in r.stdout.splitlines():
        if line.startswith("host:"):
            return line.split(":", 1)[1].strip()
    raise RuntimeError(f"Could not determine rustc host triple from:\n{r.stdout}")


def _find_rust_tool(sysroot: Path, host: str, name: str, env: dict) -> Optional[str]:
    tool_dir = sysroot / "lib" / "rustlib" / host / "bin"
    candidates = [
        tool_dir / f"{name}{_exe_suffix()}",
        tool_dir / "gcc-ld" / f"{name}{_exe_suffix()}",
    ]
    for c in candidates:
        if c.is_file():
            return str(c)
    return shutil.which(name, path=env.get("PATH"))


def _version_key(name: str) -> Tuple[int, ...]:
    nums = re.findall(r"\d+", name)
    return tuple(int(n) for n in nums) if nums else (0,)


def _find_ndk_root(env: dict) -> Optional[Path]:
    for var in ("ANDROID_NDK_HOME", "ANDROID_NDK_ROOT", "NDK_HOME"):
        val = env.get(var, "").strip()
        if val:
            p = Path(val)
            if p.is_dir():
                return p
    for sdk_var in ("ANDROID_HOME", "ANDROID_SDK_ROOT"):
        sdk = env.get(sdk_var, "").strip()
        if not sdk:
            continue
        ndk_dir = Path(sdk) / "ndk"
        if ndk_dir.is_dir():
            versions = [d for d in ndk_dir.iterdir() if d.is_dir()]
            if versions:
                versions.sort(key=lambda d: _version_key(d.name), reverse=True)
                return versions[0]
    return None


def _ndk_host_tags() -> List[str]:
    sysname = platform.system().lower()
    machine = platform.machine().lower()
    if sysname == "linux":
        return ["linux-x86_64", "linux-aarch64"]
    if sysname == "darwin":
        return ["darwin-arm64", "darwin-x86_64"] if "arm" in machine else ["darwin-x86_64", "darwin-arm64"]
    if sysname == "windows":
        return ["windows-x86_64", "windows"]
    return []


def _find_ndk_bin_dir(ndk_root: Optional[Path]) -> Optional[Path]:
    if not ndk_root:
        return None
    prebuilt = ndk_root / "toolchains" / "llvm" / "prebuilt"
    if not prebuilt.is_dir():
        return None
    for tag in _ndk_host_tags():
        b = prebuilt / tag / "bin"
        if b.is_dir():
            return b
    for child in sorted(prebuilt.iterdir()):
        b = child / "bin"
        if b.is_dir():
            return b
    return None


def _find_ndk_clang(ndk_bin: Path, clang_prefix: str, api: int) -> Optional[str]:
    suffix = ".cmd" if os.name == "nt" else ""
    exact = ndk_bin / f"{clang_prefix}{api}-clang{suffix}"
    if exact.is_file():
        return str(exact)
    # Fall back to the lowest available API >= requested, else highest available.
    pat = re.compile(rf"^{re.escape(clang_prefix)}(\d+)-clang{re.escape(suffix)}$")
    matches: List[Tuple[int, Path]] = []
    for entry in ndk_bin.iterdir():
        m = pat.match(entry.name)
        if m and entry.is_file():
            matches.append((int(m.group(1)), entry))
    if not matches:
        return None
    ge = sorted((x for x in matches if x[0] >= api), key=lambda x: x[0])
    return str(ge[0][1] if ge else sorted(matches, key=lambda x: x[0])[-1][1])


def _find_readobj(sysroot: Path, host: str, ndk_bin: Optional[Path], env: dict) -> Optional[str]:
    found = _find_rust_tool(sysroot, host, "llvm-readobj", env)
    if found:
        return found
    if ndk_bin:
        c = ndk_bin / f"llvm-readobj{_exe_suffix()}"
        if c.is_file():
            return str(c)
    return shutil.which("llvm-readobj", path=env.get("PATH"))


def _verify_so(readobj: Optional[str], abi: str, out_so: Path, env: dict) -> None:
    if not readobj:
        print(f"[{abi}] WARN: llvm-readobj not found; skipping ELF symbol verification")
        return
    ro = subprocess.run([readobj, "--needed-libs", "--dyn-symbols", str(out_so)], capture_output=True, text=True, env=env)
    if ro.returncode != 0:
        raise RuntimeError(f"llvm-readobj failed ({abi}): {ro.stderr}")
    needed: List[str] = []
    in_needed = False
    undef: List[str] = []
    exported: List[str] = []
    cur_name: Optional[str] = None
    for line in ro.stdout.splitlines():
        s = line.strip()
        if s.startswith("NeededLibraries ["):
            in_needed = True
            continue
        if in_needed:
            if s == "]":
                in_needed = False
            else:
                needed.append(s)
        if s.startswith("Name: "):
            cur_name = s.split("Name: ", 1)[1].split(" ")[0]
        elif s.startswith("Section: "):
            if cur_name:
                if "Undefined" in s:
                    undef.append(cur_name)
                elif cur_name.startswith("Java_ru_epos_fast"):
                    exported.append(cur_name)
    print(f"[{abi}] NeededLibraries={needed}")
    print(f"[{abi}] ExportedJNI={sorted(exported)}")
    unwind_undef = [u for u in undef if "Unwind" in u]
    print(f"[{abi}] Unresolved_Unwind={unwind_undef} (TotalUndefined={len(undef)})")
    if unwind_undef:
        raise RuntimeError(f"Unresolved _Unwind symbols remain ({abi}): {unwind_undef}")
    if len(exported) < 5:
        raise RuntimeError(f"Missing exported JNI symbols ({abi}): {exported}")
    if len(needed) < 3:
        raise RuntimeError(f"Missing DT_NEEDED libs ({abi}): {needed}")


def _build_with_stubs(
    rustc: str,
    lld: str,
    target: str,
    abi: str,
    emul: str,
    stubs_base: Path,
    out_so: Path,
    env: dict,
) -> None:
    sdir = stubs_base / abi
    sdir.mkdir(parents=True, exist_ok=True)
    empty_rs = stubs_base / "empty.rs"
    if not empty_rs.is_file():
        empty_rs.write_text("#![no_std]\n#![no_main]\n", encoding="utf-8")

    obj = sdir / "empty.o"
    r_obj = subprocess.run(
        [rustc, str(empty_rs), "--target", target, "--crate-type", "rlib", "--emit=obj", "-o", str(obj)],
        capture_output=True,
        text=True,
        env=env,
    )
    if r_obj.returncode != 0:
        raise RuntimeError(f"Stub obj failed ({target}): {r_obj.stderr}")

    so_stubs: List[Path] = []
    for lib in ("libc.so", "libdl.so", "libm.so", "liblog.so"):
        so_p = sdir / lib
        r_so = subprocess.run(
            [lld, "-flavor", "gnu", "-m", emul, "-shared", "-soname", lib, str(obj), "-o", str(so_p)],
            capture_output=True,
            text=True,
            env=env,
        )
        if r_so.returncode != 0:
            raise RuntimeError(f"Stub .so failed ({lib}): {r_so.stderr}")
        so_stubs.append(so_p)

    (sdir / "libunwind.a").write_bytes(b"!<arch>\n")

    cmd = [
        rustc,
        str(SRC_RS),
        "--target", target,
        "--crate-type", "cdylib",
        "-C", "opt-level=3",
        "-C", "panic=abort",
        "-C", "strip=symbols",
        "-C", f"linker={lld}",
        "-C", "linker-flavor=ld.lld",
        "-C", "link-arg=--no-as-needed",
        "-C", "link-arg=-z",
        "-C", "link-arg=max-page-size=16384",
    ]
    for st in so_stubs:
        cmd.extend(["-C", f"link-arg={st}"])
    cmd.extend(["-L", f"native={sdir}", "-o", str(out_so)])

    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    print(f"[{abi}] mode=stubs rustc rc={res.returncode} size={out_so.stat().st_size if out_so.is_file() else 0}")
    if res.stderr.strip():
        print(res.stderr.strip())
    if res.returncode != 0:
        raise RuntimeError(f"Failed building {abi} (stubs mode)")


def _build_with_ndk(
    rustc: str,
    ndk_bin: Path,
    target: str,
    abi: str,
    clang_prefix: str,
    api: int,
    out_so: Path,
    env: dict,
) -> None:
    clang = _find_ndk_clang(ndk_bin, clang_prefix, api)
    if not clang:
        raise RuntimeError(f"NDK clang for {clang_prefix} (API {api}) not found in {ndk_bin}")
    cmd = [
        rustc,
        str(SRC_RS),
        "--target", target,
        "--crate-type", "cdylib",
        "-C", "opt-level=3",
        "-C", "panic=abort",
        "-C", "strip=symbols",
        "-C", f"linker={clang}",
        "-C", "link-arg=-Wl,--no-as-needed",
        "-C", "link-arg=-Wl,-z,max-page-size=16384",
        "-C", "link-arg=-llog",
        "-o", str(out_so),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, env=env)
    print(f"[{abi}] mode=ndk clang={Path(clang).name} rustc rc={res.returncode} size={out_so.stat().st_size if out_so.is_file() else 0}")
    if res.stderr.strip():
        print(res.stderr.strip())
    if res.returncode != 0:
        raise RuntimeError(f"Failed building {abi} (ndk mode)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Build libepos_core.so for Android ABIs.")
    parser.add_argument("--mode", choices=("auto", "stubs", "ndk"), default="auto")
    parser.add_argument("--api", type=int, default=26, help="Android API level for NDK mode (default: 26)")
    parser.add_argument("--out-dir", type=Path, default=DEFAULT_JNILIBS, help="Output jniLibs directory")
    parser.add_argument("--stubs-dir", type=Path, default=ROOT / "target" / "android-stubs")
    args = parser.parse_args()

    env = _build_env()
    rustc = _find_rustc(env)
    sysroot = _rustc_sysroot(rustc, env)
    host = _rustc_host_triple(rustc, env)
    lld = _find_rust_tool(sysroot, host, "rust-lld", env)
    ndk_root = _find_ndk_root(env)
    ndk_bin = _find_ndk_bin_dir(ndk_root)
    readobj = _find_readobj(sysroot, host, ndk_bin, env)

    if args.mode == "auto":
        mode = "stubs" if lld else ("ndk" if ndk_bin else "stubs")
    else:
        mode = args.mode

    print(f"rustc={rustc} host={host} mode={mode}")
    if mode == "stubs":
        if not lld:
            raise RuntimeError("rust-lld not found in rustc sysroot or PATH. Install rustup or use --mode ndk.")
        print(f"rust-lld={lld}")
        args.stubs_dir.mkdir(parents=True, exist_ok=True)
    else:
        if not ndk_bin:
            raise RuntimeError(
                "Android NDK not found. Set ANDROID_NDK_HOME / ANDROID_NDK_ROOT (or install NDK under ANDROID_HOME/ndk)."
            )
        print(f"ndk_bin={ndk_bin}")

    if readobj:
        print(f"llvm-readobj={readobj}")

    for target, abi, emul, clang_prefix in TARGETS:
        out_dir = args.out_dir / abi
        out_dir.mkdir(parents=True, exist_ok=True)
        out_so = out_dir / "libepos_core.so"
        if mode == "stubs":
            _build_with_stubs(rustc, lld, target, abi, emul, args.stubs_dir, out_so, env)
        else:
            _build_with_ndk(rustc, ndk_bin, target, abi, clang_prefix, args.api, out_so, env)
        _verify_so(readobj, abi, out_so, env)

    return 0


if __name__ == "__main__":
    sys.exit(main())
