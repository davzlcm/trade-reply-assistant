use serde::{Deserialize, Serialize};
use std::fs;
use std::io;
use std::path::Path;

/// 主窗口最小逻辑尺寸：允许缩小到 14 寸笔记本屏幕约 1/4 的面积（如 1280×720 逻辑分辨率的 640×360）。
pub const MIN_WIDTH: f64 = 560.0;
pub const MIN_HEIGHT: f64 = 320.0;

const STATE_FILE: &str = "window-state.json";
const ASPECT_RATIO: f64 = 1.5;
const WORK_AREA_MARGIN: f64 = 16.0;
const FALLBACK_WIDTH: f64 = 1080.0;
const FALLBACK_HEIGHT: f64 = 720.0;
const MAX_REASONABLE: f64 = 10000.0;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct WindowSize {
    pub width: f64,
    pub height: f64,
}

fn state_path(directory: &Path) -> std::path::PathBuf {
    directory.join(STATE_FILE)
}

fn sanitize(size: WindowSize) -> Option<WindowSize> {
    if !size.width.is_finite() || !size.height.is_finite() {
        return None;
    }
    if size.width <= 0.0 || size.height <= 0.0 {
        return None;
    }
    if size.width > MAX_REASONABLE || size.height > MAX_REASONABLE {
        return None;
    }
    Some(WindowSize {
        width: size.width.max(MIN_WIDTH).round(),
        height: size.height.max(MIN_HEIGHT).round(),
    })
}

fn valid_work_area(width: f64, height: f64) -> bool {
    width.is_finite() && height.is_finite() && width > 0.0 && height > 0.0
}

fn fit_to_work_area(size: WindowSize, work_width: f64, work_height: f64) -> WindowSize {
    let max_width = work_width.max(MIN_WIDTH);
    let max_height = work_height.max(MIN_HEIGHT);
    WindowSize {
        width: size.width.clamp(MIN_WIDTH, max_width).round(),
        height: size.height.clamp(MIN_HEIGHT, max_height).round(),
    }
}

/// 首次启动尺寸：保持 3:2 比例，占显示器可用工作区（逻辑像素）面积的 1/3。
pub fn default_size(work_width: f64, work_height: f64) -> WindowSize {
    if !valid_work_area(work_width, work_height) {
        return WindowSize {
            width: FALLBACK_WIDTH,
            height: FALLBACK_HEIGHT,
        };
    }
    let area = (work_width * work_height) / 3.0;
    let width = (area * ASPECT_RATIO).sqrt();
    let height = width / ASPECT_RATIO;
    fit_to_work_area(WindowSize { width, height }, work_width, work_height)
}

pub fn clamp_to_work_area(size: WindowSize, work_width: f64, work_height: f64) -> WindowSize {
    let Some(size) = sanitize(size) else {
        return default_size(work_width, work_height);
    };
    if !valid_work_area(work_width, work_height) {
        return size;
    }
    let max_width = if work_width >= MIN_WIDTH + WORK_AREA_MARGIN {
        work_width - WORK_AREA_MARGIN
    } else {
        work_width.max(MIN_WIDTH)
    };
    let max_height = if work_height >= MIN_HEIGHT + WORK_AREA_MARGIN {
        work_height - WORK_AREA_MARGIN
    } else {
        work_height.max(MIN_HEIGHT)
    };
    WindowSize {
        width: size.width.clamp(MIN_WIDTH, max_width).round(),
        height: size.height.clamp(MIN_HEIGHT, max_height).round(),
    }
}

/// 读取上次退出时保存的窗口尺寸；文件缺失、损坏或越界时返回 None，回退到首次启动逻辑。
pub fn load(directory: &Path) -> Option<WindowSize> {
    let raw = fs::read_to_string(state_path(directory)).ok()?;
    let parsed: WindowSize = serde_json::from_str(&raw).ok()?;
    sanitize(parsed)
}

pub fn save(directory: &Path, size: WindowSize) -> io::Result<()> {
    let Some(size) = sanitize(size) else {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "invalid window size",
        ));
    };
    fs::create_dir_all(directory)?;
    let content = serde_json::to_string_pretty(&size)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    let path = state_path(directory);
    let temp_path = directory.join(format!("{STATE_FILE}.tmp"));
    fs::write(&temp_path, content)?;
    fs::rename(&temp_path, path)
}

pub fn initial_size(saved: Option<WindowSize>, work_area: Option<(f64, f64)>) -> WindowSize {
    let work_area = work_area.filter(|(width, height)| valid_work_area(*width, *height));
    match saved.and_then(sanitize) {
        Some(saved) => match work_area {
            Some((width, height)) => clamp_to_work_area(saved, width, height),
            None => saved,
        },
        None => match work_area {
            Some((width, height)) => default_size(width, height),
            None => default_size(0.0, 0.0),
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(label: &str) -> PathBuf {
        static COUNTER: AtomicUsize = AtomicUsize::new(0);
        let index = COUNTER.fetch_add(1, Ordering::SeqCst);
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("test-tmp")
            .join(format!(
                "window-state-{label}-{}-{index}-{nanos}",
                std::process::id()
            ));
        fs::create_dir_all(&path).unwrap();
        path
    }

    #[test]
    fn default_size_is_one_third_of_work_area() {
        for (work_width, work_height) in [(1920.0, 1040.0), (1280.0, 680.0), (2560.0, 1400.0)] {
            let size = default_size(work_width, work_height);
            let ratio = (size.width * size.height) / (work_width * work_height);
            assert!(
                (ratio - 1.0 / 3.0).abs() < 0.01,
                "ratio {ratio} for {work_width}x{work_height}"
            );
            let aspect = size.width / size.height;
            assert!(
                (aspect - ASPECT_RATIO).abs() < 0.02,
                "aspect {aspect} for {work_width}x{work_height}"
            );
            assert!(size.width >= MIN_WIDTH && size.height >= MIN_HEIGHT);
        }
    }

    #[test]
    fn default_size_respects_minimum_on_small_screens() {
        let size = default_size(640.0, 360.0);
        assert_eq!(
            size,
            WindowSize {
                width: MIN_WIDTH,
                height: MIN_HEIGHT
            }
        );
        let fallback = default_size(0.0, 0.0);
        assert_eq!(
            fallback,
            WindowSize {
                width: FALLBACK_WIDTH,
                height: FALLBACK_HEIGHT
            }
        );
    }

    #[test]
    fn saved_size_round_trips_and_invalid_files_are_ignored() {
        let directory = temp_dir("roundtrip");
        let size = WindowSize {
            width: 764.0,
            height: 448.0,
        };
        save(&directory, size).unwrap();
        assert_eq!(load(&directory), Some(size));

        fs::write(state_path(&directory), "{not-json").unwrap();
        assert_eq!(load(&directory), None);

        fs::write(state_path(&directory), r#"{"width":-10,"height":200}"#).unwrap();
        assert_eq!(load(&directory), None);

        fs::write(state_path(&directory), r#"{"width":640,"height":100}"#).unwrap();
        assert_eq!(
            load(&directory),
            Some(WindowSize {
                width: 640.0,
                height: MIN_HEIGHT
            })
        );
        let _ = fs::remove_dir_all(directory);
    }

    #[test]
    fn initial_size_restores_saved_size_and_clamps_to_smaller_screen() {
        let saved = WindowSize {
            width: 900.0,
            height: 600.0,
        };
        assert_eq!(initial_size(Some(saved), Some((1920.0, 1040.0))), saved);

        let clamped = initial_size(Some(saved), Some((1024.0, 720.0)));
        assert!(clamped.width <= 1024.0 - WORK_AREA_MARGIN);
        assert!(clamped.height <= 720.0 - WORK_AREA_MARGIN);
        assert!(clamped.width >= MIN_WIDTH && clamped.height >= MIN_HEIGHT);

        let restored_small = WindowSize {
            width: 640.0,
            height: 360.0,
        };
        assert_eq!(
            initial_size(Some(restored_small), Some((1280.0, 680.0))),
            restored_small
        );
    }

    #[test]
    fn initial_size_uses_one_third_default_when_no_saved_state() {
        let size = initial_size(None, Some((1280.0, 680.0)));
        assert_eq!(size, default_size(1280.0, 680.0));
    }
}
