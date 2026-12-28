pub mod digest;
pub mod files;
pub mod folder;
pub mod group;
pub mod history;
pub mod migrate;
pub mod package;
pub mod resolve;
pub mod series;
pub mod share;
pub mod types;
mod util;

use std::fmt::{Display, Formatter};

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct FormatError {
    pub code: String,
    pub message: String,
}

impl FormatError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self { code: code.into(), message: message.into() }
    }
}

impl Display for FormatError {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> std::fmt::Result {
        write!(formatter, "{}: {}", self.code, self.message)
    }
}

impl std::error::Error for FormatError {}

pub use digest::{canonical_text, digest, loadout_key, loadout_text, package_digest, record_digest};
pub use files::{from_files, read_directory, to_files, write_directory, FormatFile};
pub use folder::{
    merge_libraries, open_directory, plan_folder, read_folder, same_text, sync_directory, FolderChange, FolderProblem,
    LibraryConflict, LibraryFolder, Prefer, Side, SyncReport,
};
pub use group::{
    compile_group, lower_group, new_group, summarize_group, CompiledGroup, CompiledGroupActor, CompiledGroupAttack,
    GroupActorRequest, GroupDiagnostic, GroupDiagnosticSeverity, GroupEngagement, GroupEngagementAttacker,
    GroupSideSummary, GroupSummary,
};
pub use history::{record_history, restore_history, MAX_HISTORY};
pub use migrate::{migrate, migrate_fit_document};
pub use package::{merge_package, package_fit, package_group, ConflictPolicy, MergePolicy};
pub use resolve::{resolve, resolve_fit_document, resolve_with_options, scenario_request, ResolveOptions};
pub use series::{new_series, series_of};
pub use share::{
    check_package, clean_package, install_package, parse_package, share_package, Characters, InstallOptions, InstallResult,
    InstalledRecord, PackageProblem, MAX_PACKAGE_BYTES,
};
pub use types::{
    Alternative, AlternativeOption, Branch, Character, DamagePattern, Environment, Fit,
    FitCargo, FitDocument, FitDrone, FitFighter, FitLinks, FitModule, FitOptions, FitRefs,
    Fleet, FleetBuff, FleetMember, Group, GroupActor, GroupRelation, GroupRelationKind, GroupSide,
    HistoryEntry, Library, ModState, Mutation, Origin, Override, Package, PackageRoot, PackageRootKind,
    Presence, ProjectedFitLink, ProjectedItem, Publication, Scenario, Security, Series, SeriesMember,
    SeriesRelation, SeriesTarget, Ship, Slot, SdeRef,
    TargetProfile, Workspace,
};
