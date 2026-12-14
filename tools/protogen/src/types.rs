//! The protocol types of a Par module, and what the generators need to know about them.
use par_core::frontend::TypeDef;
use par_core::frontend::Type;
use par_core::frontend::language::Universal;
use std::collections::BTreeSet;

pub type Ty = Type<Universal>;

/// A protocol type: a type definition of the module with at least one continuation parameter.
pub struct Protocol {
    pub name: String,
    pub params: Vec<String>,
    /// Parameters carried as values (they occur in a payload: the left of a pair or a function).
    pub data: BTreeSet<String>,
    /// The other parameters: what the protocol continues with.
    pub conts: Vec<String>,
    pub body: Ty,
}

pub struct Protocols {
    pub module: String,
    pub list: Vec<Protocol>,
}

impl Protocols {
    pub fn from_module(defs: &[TypeDef<Universal>], module: &str) -> Self {
        let mut list = Vec::new();
        for def in defs.iter().filter(|d| d.name.module.module == module) {
            let params: Vec<String> = def.params.iter().map(|p| p.name.string.to_string()).collect();
            let mut data = BTreeSet::new();
            payload_vars(&def.typ, false, &mut data);
            let conts: Vec<String> = params.iter().filter(|p| !data.contains(*p)).cloned().collect();
            if conts.is_empty() {
                continue;
            }
            list.push(Protocol {
                name: def.name.primary.clone(),
                params,
                data,
                conts,
                body: def.typ.clone(),
            });
        }
        Protocols { module: module.to_string(), list }
    }

    pub fn get(&self, name: &str) -> Option<&Protocol> {
        self.list.iter().find(|p| p.name == name)
    }
}

/// The type variables of a type that occur in payload position.
pub fn payload_vars_pub(ty: &Ty, out: &mut BTreeSet<String>) {
    payload_vars(ty, false, out)
}

/// Collects the type variables that occur in payload position.
fn payload_vars(ty: &Ty, in_payload: bool, out: &mut BTreeSet<String>) {
    match ty {
        Type::Var(_, name) | Type::DualVar(_, name) => {
            if in_payload {
                out.insert(name.string.to_string());
            }
        }
        Type::Pair(_, left, right, _) | Type::Function(_, left, right, _) => {
            payload_vars(left, true, out);
            payload_vars(right, in_payload, out);
        }
        Type::Name(_, _, args) | Type::DualName(_, _, args) => {
            for a in args {
                payload_vars(a, in_payload, out);
            }
        }
        Type::Either(_, branches) | Type::Choice(_, branches) => {
            for b in branches.values() {
                payload_vars(&b.typ, in_payload, out);
            }
        }
        Type::Recursive { body, .. } | Type::Iterative { body, .. } => payload_vars(body, in_payload, out),
        Type::Box(_, _, t) | Type::DualBox(_, _, t) => payload_vars(t, in_payload, out),
        Type::Exists(_, _, t) | Type::Forall(_, _, t) => payload_vars(t, in_payload, out),
        _ => {}
    }
}

/// Par source syntax for a type, with module-qualified names (`Types.Pos`, `List<Nat>`, …).
pub fn show(ty: &Ty) -> String {
    match ty {
        Type::Primitive(_, p) => p.to_string(),
        Type::Var(_, n) => n.string.to_string(),
        Type::Name(_, name, args) => {
            let base = qualified(&name.module, &name.primary);
            if args.is_empty() {
                base
            } else {
                format!("{base}<{}>", args.iter().map(show).collect::<Vec<_>>().join(", "))
            }
        }
        Type::Pair(_, l, r, _) => {
            // `(a) (b) !` reads `(a, b)!`
            let mut items = vec![show(l)];
            let mut rest = r.as_ref();
            while let Type::Pair(_, l2, r2, _) = rest {
                items.push(show(l2));
                rest = r2;
            }
            match rest {
                Type::Break(_) => format!("({})!", items.join(", ")),
                other => format!("({}) {}", items.join(", "), show(other)),
            }
        }
        Type::Break(_) => "!".into(),
        Type::Either(_, bs) => format!(
            "either {{ {} }}",
            bs.iter().map(|(l, b)| format!(".{} {}", l.string, show(&b.typ))).collect::<Vec<_>>().join(", ")
        ),
        Type::Choice(_, bs) => format!(
            "choice {{ {} }}",
            bs.iter().map(|(l, b)| format!(".{}{} => {}", l.string, if b.cleanup { "*" } else { "" }, show(&b.typ))).collect::<Vec<_>>().join(", ")
        ),
        Type::Self_(_, label) => match label {
            Some(l) => format!("self@{}", l.string),
            None => "self".into(),
        },
        Type::Iterative { label, body, .. } => format!("iterative{} {}", at(label), show(body)),
        Type::Recursive { label, body, .. } => format!("recursive{} {}", at(label), show(body)),
        Type::Box(_, _, t) => format!("box {}", show(t)),
        other => format!("<{other:?}>"),
    }
}

fn at(label: &Option<par_core::frontend::language::LocalName>) -> String {
    label.as_ref().map(|l| format!("@{}", l.string)).unwrap_or_default()
}

/// `Module.Name`, or just `Name` for a module's primary type (`List`, `Option`, `Nat`…).
pub fn qualified(module: &Universal, primary: &str) -> String {
    if module.module == primary { primary.to_string() } else { format!("{}.{}", module.module, primary) }
}
