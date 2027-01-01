use reqwest::Client;
use std::sync::OnceLock;
use std::time::Duration;

static CLIENT: OnceLock<Client> = OnceLock::new();

pub fn client() -> Client {
    CLIENT
        .get_or_init(|| {
            Client::builder()
                .connect_timeout(Duration::from_secs(20))
                .user_agent("TradeReplyAssistant/3.3.6")
                .build()
                .unwrap_or_else(|_| Client::new())
        })
        .clone()
}
