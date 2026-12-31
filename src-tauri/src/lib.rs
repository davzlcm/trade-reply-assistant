mod chunking;
mod commands;
mod dedicated_translator;
mod definitions;
mod dpapi;
mod email;
mod errors;
mod http;
mod i18n;
mod message;
mod prompts;
mod providers;
mod settings;
mod translator;
mod util;
mod window_state;

#[cfg(test)]
mod test_http;

#[cfg(desktop)]
mod desktop;
#[cfg(desktop)]
pub use desktop::*;

#[cfg(target_os = "android")]
mod android;
#[cfg(target_os = "android")]
pub use android::{run, AppState};
