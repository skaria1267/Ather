// Windows user-scoped DPAPI. The ciphertext is stored alongside the provider.
use super::Result;
use std::{ffi::c_void, ptr::null_mut};
#[repr(C)]
struct Blob {
    len: u32,
    data: *mut u8,
}
#[link(name = "crypt32")]
extern "system" {
    fn CryptProtectData(
        input: *mut Blob,
        desc: *const u16,
        entropy: *mut Blob,
        reserved: *mut c_void,
        prompt: *mut c_void,
        flags: u32,
        result: *mut Blob,
    ) -> i32;
    fn CryptUnprotectData(
        input: *mut Blob,
        desc: *mut *mut u16,
        entropy: *mut Blob,
        reserved: *mut c_void,
        prompt: *mut c_void,
        flags: u32,
        result: *mut Blob,
    ) -> i32;
}
#[link(name = "kernel32")]
extern "system" {
    fn LocalFree(ptr: *mut c_void) -> *mut c_void;
}
fn transform(b: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    let mut source = Blob {
        len: b.len().try_into().map_err(|_| "size")?,
        data: b.as_ptr() as *mut _,
    };
    let mut out = Blob {
        len: 0,
        data: null_mut(),
    };
    // DPAPI allocates out with LocalAlloc. Copy before releasing it with LocalFree.
    unsafe {
        let ok = if encrypt {
            CryptProtectData(
                &mut source,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                1,
                &mut out,
            )
        } else {
            CryptUnprotectData(
                &mut source,
                null_mut(),
                null_mut(),
                null_mut(),
                null_mut(),
                1,
                &mut out,
            )
        };
        if ok == 0 || out.data.is_null() {
            return Err("storage".into());
        }
        let value = std::slice::from_raw_parts(out.data, out.len as usize).to_vec();
        LocalFree(out.data.cast());
        Ok(value)
    }
}
pub fn encrypt(k: &str) -> Result<Vec<u8>> {
    transform(k.as_bytes(), true)
}
pub fn decrypt(b: &[u8]) -> Result<String> {
    String::from_utf8(transform(b, false)?).map_err(|_| "storage".into())
}
