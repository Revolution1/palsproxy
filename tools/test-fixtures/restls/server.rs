use args::Opt;

use structopt::StructOpt;
#[path = "../args.rs"] mod args;
#[path = "../client_hello.rs"] mod client_hello;
#[path = "../common.rs"] mod common;
#[path = "../restls.rs"] mod restls;
#[path = "../server_hello.rs"] mod server_hello;
#[path = "../utils.rs"] mod utils;
#[path = "../client_key_exchange.rs"] mod client_key_exchange;

use std::{io::Result, sync::Arc};

#[tokio::main]
async fn main() -> Result<()> {
    let mut options = Opt::from_args();
    let port: u16 = std::env::var("PALSPROXY_TEST_HANDSHAKE_PORT").expect("test port").parse().expect("valid test port");
    assert!(port >= 1024);
    assert!(options.server_hostname == "127.0.0.1:443");
    options.server_hostname = format!("127.0.0.1:{}", port);
    let collector = tracing_subscriber::fmt()
        .with_max_level(options.log_level)
        .with_target(if cfg!(feature = "debug_info") {
            true
        } else {
            false
        })
        .finish();
    let _ = tracing::subscriber::set_global_default(collector);

    if let Err(e) = restls::start(Arc::new(options)).await {
        tracing::error!("failed to start Restls server: {:?}", e);
    }
    Ok(())
}
