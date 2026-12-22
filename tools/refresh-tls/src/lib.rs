// A fresh instance per HTTPS request. The host copies input into a fixed
// buffer, then drains TLS records and authenticated plaintext separately.
use rustls::{pki_types::ServerName, ClientConfig, ClientConnection, RootCertStore};
use std::{
    cell::RefCell,
    io::{Read, Write},
    sync::Arc,
};

#[derive(Default)]
struct State {
    conn: Option<ClientConnection>,
    buf: Vec<u8>,
    request: Option<Vec<u8>>,
    wire: Vec<u8>,
    clear: Vec<u8>,
}

thread_local! { static TLS: RefCell<State> = RefCell::new(State::default()); }

#[no_mangle]
pub extern "C" fn buffer() -> *mut u8 {
    TLS.with_borrow_mut(|s| {
        s.buf.resize(65536, 0);
        s.buf.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn start(host: usize, end: usize) {
    TLS.with_borrow_mut(|s| {
        let name =
            ServerName::try_from(String::from_utf8(s.buf[..host].to_vec()).unwrap()).unwrap();
        let roots = RootCertStore::from_iter(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let mut cfg =
            ClientConfig::builder_with_provider(Arc::new(rustls::crypto::ring::default_provider()))
                .with_safe_default_protocol_versions()
                .unwrap()
                .with_root_certificates(roots)
                .with_no_client_auth();
        cfg.alpn_protocols = vec![b"http/1.1".to_vec()];
        s.request = Some(s.buf[host..end].to_vec());
        s.conn = Some(ClientConnection::new(Arc::new(cfg), name).unwrap());
    });
}

// -1 means TLS validation/protocol error. A clean TLS close is distinct
// from an untrusted TCP EOF for close-delimited HTTP bodies.
#[no_mangle]
pub extern "C" fn step(n: usize) -> i32 {
    TLS.with_borrow_mut(|s| {
        let c = s.conn.as_mut().unwrap();
        s.wire.clear();
        s.clear.clear();
        let mut data = &s.buf[..n];
        let mut closed = false;
        while !data.is_empty() {
            if !matches!(c.read_tls(&mut data), Ok(1..)) {
                return -1;
            }
            let Ok(state) = c.process_new_packets() else {
                return -1;
            };
            closed = state.peer_has_closed();
            if !c.is_handshaking() {
                if let Some(request) = s.request.take() {
                    if c.writer().write_all(&request).is_err() {
                        return -1;
                    }
                }
            }
            let mut b = [0u8; 16384];
            while let Ok(n) = c.reader().read(&mut b) {
                if n == 0 {
                    break;
                }
                s.clear.extend_from_slice(&b[..n]);
            }
        }
        while c.wants_write() {
            c.write_tls(&mut s.wire).unwrap();
        }
        closed as i32
    })
}

#[no_mangle]
pub extern "C" fn output(plain: bool) -> *const u8 {
    TLS.with_borrow(|s| {
        if plain {
            s.clear.as_ptr()
        } else {
            s.wire.as_ptr()
        }
    })
}
#[no_mangle]
pub extern "C" fn length(plain: bool) -> usize {
    TLS.with_borrow(|s| if plain { s.clear.len() } else { s.wire.len() })
}
#[no_mangle]
pub extern "C" fn headers(n: usize) -> i32 {
    TLS.with_borrow(|s| {
        let mut h = [httparse::EMPTY_HEADER; 128];
        match httparse::Response::new(&mut h).parse(&s.buf[..n]) {
            Ok(httparse::Status::Complete(len)) => len as i32,
            Ok(httparse::Status::Partial) => 0,
            Err(_) => -1,
        }
    })
}
