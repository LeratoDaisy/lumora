# Lumora Implementation Plan

## Goal

Move Lumora's user profile, Lumora Spaces, Lightbook memories, daily check-ins, comments, and reactions from device-only storage to authenticated Supabase persistence while preserving private/shared visibility and role permissions.

## Architecture

- Expo + React Native + TypeScript for the client.
- Supabase Auth owns authentication and session persistence.
- PostgreSQL stores Lumora profiles, spaces, memberships, memories, check-ins, comments, and reactions.
- Row Level Security (RLS) is the primary authorization boundary.
- Client contexts provide the existing UI with the same data shapes while reading/writing Supabase rows.
- Supabase SECURITY DEFINER functions are used only for controlled Space creation/joining; execution is limited to authenticated users.

## Phases

### 1. Foundation
- [x] Authentication with Supabase Auth.
- [x] Expo Router navigation and onboarding.
- [x] Theme and role-aware UI.

### 2. Backend persistence
- [x] Profiles table and profile RLS.
- [x] Lumora Spaces and memberships.
- [x] Memories with private/shared visibility.
- [x] Daily check-ins.
- [x] Comments and reactions.
- [x] RLS policies for membership, ownership, visibility, and caregiver restrictions.
- [x] Revoke public/anonymous execution of Space RPCs.

### 3. Client integration
- [x] Replace AsyncStorage-only memories with Supabase CRUD.
- [x] Replace AsyncStorage-only check-ins with Supabase CRUD.
- [x] Replace AsyncStorage-only comments/reactions with Supabase CRUD.
- [x] Restore onboarding profile and Space from Supabase on an existing session.
- [x] Create patient-owned Spaces through the protected RPC.
- [x] Prevent non-members from completing Space setup as if they were invited.

### 4. Validation
- [x] Add automated source/persistence contract tests.
- [ ] Add a dedicated Supabase integration test environment with seeded users for end-to-end RLS tests.
- [ ] Add Supabase Storage for cross-device photo uploads. Current memory records persist photo URIs as metadata; uploaded image bytes are not yet a shared Storage feature.
- [ ] Record and attach the final Loom demonstration link.

## Security model

- A user can read data only where the database RLS policy allows it.
- Private memories/check-ins remain restricted to their creator.
- Shared content is visible to members of the same Lumora Space.
- Caregivers cannot create memories or check-ins.
- Comments and reactions require shared content.
- Users cannot arbitrarily grant themselves a different Space role.
- Space creation/joining uses controlled server-side functions.
- No Supabase service-role or secret key is shipped to the client.

## AI-assisted development

AI assistance was used to inspect the existing application, identify device-only persistence, design the database/RLS model, implement the client persistence layer, and validate the resulting repository structure. Security decisions were kept server-side through Supabase RLS rather than relying on client-only checks.

## Known limitations

1. Photo binary storage is not yet implemented; memory metadata can reference an image URI, but the URI itself is not a cross-device upload.
2. Family-member/caregiver invitation UX is not yet complete; the database supports controlled joining, but the current onboarding screen requires an existing membership for non-patient roles.
3. Full multi-user RLS integration tests require authenticated test identities and should run against a disposable Supabase environment rather than production data.
