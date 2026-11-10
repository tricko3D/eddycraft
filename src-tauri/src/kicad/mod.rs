//! KiCad import boundary. Full S-expression parsing/CLI integration follows in 0.3.
//! This module owns source snapshots and change detection, never the UI.

pub mod importer;
pub mod mapping;
pub mod footprint;
pub mod library_resolver;

use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentSnapshot {
    pub uuid: String,
    pub reference: String,
    pub footprint: String,
    pub pins: BTreeMap<String, String>, // pad number -> net stable identity
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceSnapshot {
    pub components: BTreeMap<String, ComponentSnapshot>, // keyed by KiCad UUID
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum ComponentChange {
    Added { after: ComponentSnapshot },
    Removed { before: ComponentSnapshot },
    Modified { before: ComponentSnapshot, after: ComponentSnapshot },
}

/// The caller reviews this diff before changing any physical placement or wire.
pub fn compare_snapshots(before: &SourceSnapshot, after: &SourceSnapshot) -> Vec<ComponentChange> {
    let ids: BTreeSet<_> = before
        .components
        .keys()
        .chain(after.components.keys())
        .collect();
    ids.into_iter()
        .filter_map(|id| match (before.components.get(id), after.components.get(id)) {
            (None, Some(after)) => Some(ComponentChange::Added {
                after: after.clone(),
            }),
            (Some(before), None) => Some(ComponentChange::Removed {
                before: before.clone(),
            }),
            (Some(before), Some(after)) if before != after => Some(ComponentChange::Modified {
                before: before.clone(),
                after: after.clone(),
            }),
            _ => None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn component(id: &str, reference: &str) -> ComponentSnapshot {
        ComponentSnapshot {
            uuid: id.to_string(),
            reference: reference.to_string(),
            footprint: "Resistor_SMD:R_0805".into(),
            pins: BTreeMap::from([("1".into(), "GND".into())]),
        }
    }

    #[test]
    fn identifies_added_removed_and_modified_by_stable_uuid() {
        let before = SourceSnapshot {
            components: BTreeMap::from([
                ("a".into(), component("a", "R1")),
                ("b".into(), component("b", "R2")),
            ]),
        };
        let after = SourceSnapshot {
            components: BTreeMap::from([
                ("a".into(), component("a", "R9")),
                ("c".into(), component("c", "R3")),
            ]),
        };
        let changes = compare_snapshots(&before, &after);
        assert_eq!(changes.len(), 3);
        assert!(changes.iter().any(|c| matches!(c, ComponentChange::Modified { .. })));
        assert!(changes.iter().any(|c| matches!(c, ComponentChange::Removed { .. })));
        assert!(changes.iter().any(|c| matches!(c, ComponentChange::Added { .. })));
    }

    #[test]
    fn does_not_report_unchanged_component() {
        let snap = SourceSnapshot {
            components: BTreeMap::from([("x".into(), component("x", "U1"))]),
        };
        assert!(compare_snapshots(&snap, &snap).is_empty());
    }
}

pub mod watch;
