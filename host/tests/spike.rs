//! Drives `par/src/Spike.par` through the raw Handle API, the same steps the TS mirror will take.
//! Requires `par compile` to have been run in ../par.

use dragon_host::program::Program;
use par_runtime::spawn::TokioSpawn;
use par_runtime::data::Data;
use par_runtime::primitive::{Number, Primitive};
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
        let view = game.receive_data().await;
        match game.case().await.as_str() {
            "won" => {
                game.continue_();
                assert!(matches!(&view, Data::Pair(turn, _) if nat(turn) == 3), "won after 3 turns: {view}");
                break;
            }
            "turn" => {
                game.signal("act".into());
                let _candidates = game.receive_data().await;
                // Walk the candidates, deciding on each element by its value: take (turn, 1).
                loop {
                    match game.case().await.as_str() {
                        "item" => {
                            // Pos = (x, y)! = Pair(x, Pair(y, Unit))
                            let pos = game.receive_data().await;
                            let Data::Pair(_, rest) = &pos else { panic!("bad pos {pos}") };
                            let Data::Pair(y, _) = rest.as_ref() else { panic!("bad pos {pos}") };
                            if nat(y) == 1 {
                                game.signal("take".into());
                                break;
                            }
                            game.signal("skip".into());
                        }
                        other => panic!("unexpected walk branch {other}"),
                    }
                }
                match game.case().await.as_str() {
                    "shown" => rolls.push(nat(&game.receive_data().await)),
                    other => panic!("unexpected reveal branch {other}"),
                }
            }
            other => panic!("unexpected game branch {other}"),
        }
    }
    println!("rolls: {rolls:?}");
    assert_eq!(rolls, vec![3, 2, 5]);
}

fn nat(data: &Data) -> u64 {
    match data {
        Data::Primitive(Primitive::Number(Number::Zero)) => 0,
        Data::Primitive(Primitive::Number(Number::Int(i))) => i.try_into().unwrap(),
        other => panic!("expected a number, got {other}"),
    }
}
