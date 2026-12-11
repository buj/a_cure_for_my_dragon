//! Drives `par/src/Spike.par` through the raw Handle API, the same steps the TS mirror will take.
//! Requires `par compile` to have been run in ../par.

use dragon_host::json::to_json;
use dragon_host::program::Program;
use par_runtime::spawn::TokioSpawn;
use serde_json::json;
use std::sync::Arc;

#[tokio::test(flavor = "multi_thread")]
async fn spike_session_round_trip() {
    let bytes = std::fs::read(concat!(env!("CARGO_MANIFEST_DIR"), "/../par/compiled.pvm"))
        .expect("run `par compile` in ../par first");
    let program = Program::load(&bytes).unwrap();
    let name = program
        .definitions()
        .into_iter()
        .find(|n| n.ends_with("Spike.Main"))
        .expect("Spike.Main in the artifact");
    let mut game = program.start(Arc::new(TokioSpawn::new()), &name).unwrap();

    let mut rolls = vec![];
    loop {
        let view = to_json(&game.receive_data().await);
        match game.case().await.as_str() {
            "won" => {
                game.continue_();
                assert_eq!(view[0], json!(3), "won after 3 turns: {view}");
                break;
            }
            "turn" => {
                game.signal("act".into());
                let _candidates = to_json(&game.receive_data().await);
                // Walk the candidates, deciding on each element by its value: take (turn, 1).
                loop {
                    match game.case().await.as_str() {
                        "item" => {
                            let pos = to_json(&game.receive_data().await);
                            if pos[1][0] == json!(1) {
                                game.signal("take".into());
                                break;
                            }
                            game.signal("skip".into());
                        }
                        other => panic!("unexpected walk branch {other}"),
                    }
                }
                match game.case().await.as_str() {
                    "shown" => rolls.push(to_json(&game.receive_data().await)),
                    other => panic!("unexpected reveal branch {other}"),
                }
            }
            other => panic!("unexpected game branch {other}"),
        }
    }
    println!("rolls: {rolls:?}");
    assert_eq!(rolls.len(), 3);
}
