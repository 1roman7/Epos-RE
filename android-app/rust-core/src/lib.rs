#![allow(non_snake_case, clippy::missing_safety_doc)]

use std::fs;
use std::path::Path;
use std::ptr;

type JNIEnv = *const *const usize;
type JObject = *mut std::ffi::c_void;
type JClass = JObject;
type JString = JObject;
type JArray = JObject;
type JDoubleArray = JObject;
type JSize = i32;
type JInt = i32;
type JDouble = f64;
type JBoolean = u8;

const JNI_ABORT: JInt = 2;

/* -------------------------------------------------------------------------
   Safe `_Unwind_*` definitions for `-C panic=abort` Android cdylib linking
   without requiring external NDK `libgcc_eh.a` / `libunwind.a`.
   ------------------------------------------------------------------------- */
#[no_mangle]
pub extern "C" fn _Unwind_Resume(_obj: *mut u8) -> ! {
    std::process::abort()
}
#[no_mangle]
pub extern "C" fn _Unwind_Backtrace(_trace: *const u8, _arg: *mut u8) -> i32 {
    5
}
#[no_mangle]
pub extern "C" fn _Unwind_GetIP(_ctx: *const u8) -> usize {
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_GetIPInfo(_ctx: *const u8, ip_before: *mut i32) -> usize {
    if !ip_before.is_null() {
        unsafe { *ip_before = 0 };
    }
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_GetTextRelBase(_ctx: *const u8) -> usize {
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_GetDataRelBase(_ctx: *const u8) -> usize {
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_GetLanguageSpecificData(_ctx: *const u8) -> usize {
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_GetRegionStart(_ctx: *const u8) -> usize {
    0
}
#[no_mangle]
pub extern "C" fn _Unwind_SetGR(_ctx: *mut u8, _index: i32, _val: usize) {}
#[no_mangle]
pub extern "C" fn _Unwind_SetIP(_ctx: *mut u8, _val: usize) {}
#[no_mangle]
pub extern "C" fn _Unwind_VRS_Get(_ctx: *mut u8, _regclass: i32, _regno: u32, _repr: i32, _valp: *mut u8) -> i32 {
    8
}
#[no_mangle]
pub extern "C" fn _Unwind_VRS_Set(_ctx: *mut u8, _regclass: i32, _regno: u32, _repr: i32, _valp: *mut u8) -> i32 {
    8
}
#[no_mangle]
pub extern "C" fn __gnu_unwind_frame(_ctx: *mut u8, _ucbp: *mut u8) -> i32 {
    8
}

/* -------------------------------------------------------------------------
   JNI UTF-16 & Primitive Array Helpers (Verified against JDK17 jni.h)
   ------------------------------------------------------------------------- */
unsafe fn jni_fn<F: Copy>(env: JNIEnv, slot: usize) -> F {
    let table = *env;
    let ptr_val = *table.add(slot);
    std::mem::transmute_copy::<usize, F>(&ptr_val)
}

unsafe fn from_jstring(env: JNIEnv, s: JString) -> Option<String> {
    if env.is_null() || s.is_null() {
        return None;
    }
    let get_len: unsafe extern "C" fn(JNIEnv, JString) -> JSize = jni_fn(env, 164);
    let get_chars: unsafe extern "C" fn(JNIEnv, JString, *mut JBoolean) -> *const u16 = jni_fn(env, 165);
    let rel_chars: unsafe extern "C" fn(JNIEnv, JString, *const u16) = jni_fn(env, 166);

    let len = get_len(env, s);
    if len <= 0 {
        return Some(String::new());
    }
    let mut is_copy: JBoolean = 0;
    let chars = get_chars(env, s, &mut is_copy);
    if chars.is_null() {
        return None;
    }
    let slice = std::slice::from_raw_parts(chars, len as usize);
    let out = String::from_utf16_lossy(slice);
    rel_chars(env, s, chars);
    Some(out)
}

unsafe fn to_jstring(env: JNIEnv, s: &str) -> JString {
    if env.is_null() {
        return ptr::null_mut();
    }
    let new_str: unsafe extern "C" fn(JNIEnv, *const u16, JSize) -> JString = jni_fn(env, 163);
    let utf16: Vec<u16> = s.encode_utf16().collect();
    new_str(env, utf16.as_ptr(), utf16.len() as JSize)
}

unsafe fn read_double_array(env: JNIEnv, arr: JDoubleArray) -> Vec<f64> {
    if env.is_null() || arr.is_null() {
        return Vec::new();
    }
    let get_len: unsafe extern "C" fn(JNIEnv, JArray) -> JSize = jni_fn(env, 171);
    let get_elems: unsafe extern "C" fn(JNIEnv, JDoubleArray, *mut JBoolean) -> *mut JDouble = jni_fn(env, 190);
    let rel_elems: unsafe extern "C" fn(JNIEnv, JDoubleArray, *mut JDouble, JInt) = jni_fn(env, 198);

    let len = get_len(env, arr);
    if len <= 0 {
        return Vec::new();
    }
    let mut is_copy: JBoolean = 0;
    let ptr_elems = get_elems(env, arr, &mut is_copy);
    if ptr_elems.is_null() {
        return Vec::new();
    }
    let out = std::slice::from_raw_parts(ptr_elems, len as usize).to_vec();
    rel_elems(env, arr, ptr_elems, JNI_ABORT);
    out
}

/* -------------------------------------------------------------------------
   Exported JNI API -> ru.epos.fast.RustCore
   ------------------------------------------------------------------------- */
#[no_mangle]
pub unsafe extern "C" fn Java_ru_epos_fast_RustCore_nativeVersion(
    env: JNIEnv,
    _cls: JClass,
) -> JString {
    to_jstring(env, "epos-rust-core/1.0.0")
}

#[no_mangle]
pub unsafe extern "C" fn Java_ru_epos_fast_RustCore_nativeCalcWeightedAvg(
    env: JNIEnv,
    _cls: JClass,
    values: JDoubleArray,
    weights: JDoubleArray,
) -> JDouble {
    let vals = read_double_array(env, values);
    let ws = read_double_array(env, weights);
    let n = vals.len().min(ws.len());
    if n == 0 {
        return -1.0;
    }
    let mut sum = 0.0_f64;
    let mut wsum = 0.0_f64;
    for i in 0..n {
        let w = if ws[i] > 0.0 { ws[i] } else { 1.0 };
        sum += vals[i] * w;
        wsum += w;
    }
    if wsum > 0.0 { sum / wsum } else { -1.0 }
}

#[no_mangle]
pub unsafe extern "C" fn Java_ru_epos_fast_RustCore_nativeHowManyFivesNeeded(
    env: JNIEnv,
    _cls: JClass,
    values: JDoubleArray,
    weights: JDoubleArray,
    target: JDouble,
) -> JInt {
    let vals = read_double_array(env, values);
    let ws = read_double_array(env, weights);
    let n = vals.len().min(ws.len());
    if n == 0 {
        return 0;
    }
    let mut sum = 0.0_f64;
    let mut wsum = 0.0_f64;
    for i in 0..n {
        let w = if ws[i] > 0.0 { ws[i] } else { 1.0 };
        sum += vals[i] * w;
        wsum += w;
    }
    if wsum <= 0.0 || (sum / wsum) >= target {
        return 0;
    }
    let mut needed = 0_i32;
    while needed < 20 && ((sum + 5.0 * (needed as f64)) / (wsum + (needed as f64))) < target {
        needed += 1;
    }
    needed
}

#[no_mangle]
pub unsafe extern "C" fn Java_ru_epos_fast_RustCore_nativeReadFile(
    env: JNIEnv,
    _cls: JClass,
    path_j: JString,
) -> JString {
    let Some(path_str) = from_jstring(env, path_j) else {
        return to_jstring(env, "");
    };
    match fs::read_to_string(&path_str) {
        Ok(content) => to_jstring(env, &content),
        Err(_) => to_jstring(env, ""),
    }
}

#[no_mangle]
pub unsafe extern "C" fn Java_ru_epos_fast_RustCore_nativeWriteFile(
    env: JNIEnv,
    _cls: JClass,
    path_j: JString,
    content_j: JString,
) -> JBoolean {
    let (Some(path_str), Some(content)) = (from_jstring(env, path_j), from_jstring(env, content_j)) else {
        return 0;
    };
    let path = Path::new(&path_str);
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let tmp_path = format!("{}.tmp", path_str);
    if fs::write(&tmp_path, content.as_bytes()).is_err() {
        return 0;
    }
    if fs::rename(&tmp_path, path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return if fs::write(path, content.as_bytes()).is_ok() { 1 } else { 0 };
    }
    1
}
