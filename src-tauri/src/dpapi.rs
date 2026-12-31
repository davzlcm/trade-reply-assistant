#[cfg(not(target_os = "android"))]
use base64::{engine::general_purpose::STANDARD, Engine};

#[cfg(windows)]
fn protect_bytes(plaintext: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::{LocalFree, HLOCAL};
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: plaintext.len() as u32,
        pbData: plaintext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let result =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as HLOCAL);
    }
    Ok(result)
}

#[cfg(windows)]
fn unprotect_bytes(ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    use windows_sys::Win32::Foundation::{LocalFree, HLOCAL};
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let input = CRYPT_INTEGER_BLOB {
        cbData: ciphertext.len() as u32,
        pbData: ciphertext.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(std::io::Error::last_os_error().to_string());
    }
    let result =
        unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec() };
    unsafe {
        LocalFree(output.pbData as HLOCAL);
    }
    Ok(result)
}

#[cfg(not(any(windows, target_os = "android")))]
fn protect_bytes(_plaintext: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI 仅支持 Windows".to_string())
}

#[cfg(not(any(windows, target_os = "android")))]
fn unprotect_bytes(_ciphertext: &[u8]) -> Result<Vec<u8>, String> {
    Err("DPAPI 仅支持 Windows".to_string())
}

/// 与 Electron `safeStorage` 的 Windows 编码保持一致：`v10` + DPAPI 密文。
#[cfg(not(target_os = "android"))]
pub fn encrypt_to_base64(plaintext: &str) -> Result<String, String> {
    let protected = protect_bytes(plaintext.as_bytes())?;
    let mut blob = Vec::with_capacity(3 + protected.len());
    blob.extend_from_slice(b"v10");
    blob.extend_from_slice(&protected);
    Ok(STANDARD.encode(blob))
}

/// 读取本应用写入的 v10 格式，同时兼容旧版 Electron 设置中的同一格式。
#[cfg(not(target_os = "android"))]
pub fn decrypt_from_base64(encoded: &str) -> Result<String, String> {
    let raw = STANDARD
        .decode(encoded.trim())
        .map_err(|error| format!("base64 解码失败：{error}"))?;
    let payload = if raw.starts_with(b"v10") {
        &raw[3..]
    } else {
        raw.as_slice()
    };
    let plain = unprotect_bytes(payload)?;
    String::from_utf8(plain).map_err(|error| format!("密钥内容不是有效的 UTF-8：{error}"))
}

#[cfg(target_os = "android")]
pub fn encrypt_to_base64(plaintext: &str) -> Result<String, String> {
    android_secure_storage("encryptKey", plaintext)
}

#[cfg(target_os = "android")]
pub fn decrypt_from_base64(encoded: &str) -> Result<String, String> {
    android_secure_storage("decryptKey", encoded)
}

#[cfg(target_os = "android")]
fn android_secure_storage(command: &str, text: &str) -> Result<String, String> {
    let response: serde_json::Value =
        crate::android::platform_call(command, serde_json::json!({ "text": text }))?;
    response["text"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| "Invalid response from Android secure storage".to_string())
}
