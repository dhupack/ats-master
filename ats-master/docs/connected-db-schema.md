# Connected Supabase DB schema

Generated from PostgREST OpenAPI metadata on 2026-04-21T09:49:12.752Z.

Tables exposed in public schema: 18

## application_emails

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `gmail_message_id` | `string:text` | nullable/optional |  |
| `gmail_thread_id` | `string:text` | nullable/optional |  |
| `owner_user_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `direction` | `string:text` | required |  |
| `sync_status` | `string:text` | required | default: "synced" |
| `from_address` | `string:text` | nullable/optional |  |
| `to_addresses` | `unknown:jsonb` | required |  |
| `cc_addresses` | `unknown:jsonb` | required |  |
| `bcc_addresses` | `unknown:jsonb` | required |  |
| `subject` | `string:text` | nullable/optional |  |
| `snippet` | `string:text` | nullable/optional |  |
| `body_text` | `string:text` | nullable/optional |  |
| `body_html` | `string:text` | nullable/optional |  |
| `sent_at` | `string:timestamp with time zone` | nullable/optional |  |
| `received_at` | `string:timestamp with time zone` | nullable/optional |  |
| `raw_payload` | `unknown:jsonb` | nullable/optional |  |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |

## applications

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `candidate_id` | `string:uuid` | required | Note: This is a Foreign Key to `candidates.id`.<fk table='candidates' column='id'/> |
| `job_opening_id` | `string:uuid` | required | Note: This is a Foreign Key to `job_openings.id`.<fk table='job_openings' column='id'/> |
| `assigned_to` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `current_stage` | `string:text` | nullable/optional | default: "resume_screening" |
| `stage_updated_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `ai_call_attempts` | `integer:integer` | nullable/optional | default: 0 |
| `screening_result` | `string:text` | nullable/optional | default: "pending" |
| `overall_feedback` | `string:text` | nullable/optional |  |
| `aggregated_ai_fields` | `unknown:jsonb` | nullable/optional |  |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `is_archived` | `boolean:boolean` | required | default: false |
| `ai_call_attempt_limit` | `integer:integer` | required | default: 2 |

## bot_configurations

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `blueprint_id` | `string:text` | required |  |
| `agent_name` | `string:text` | required |  |
| `job_opening_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `job_openings.id`.<fk table='job_openings' column='id'/> |
| `greeting_prefix` | `string:text` | required | default: "Hi {{name}}, this is a call from our recruitment team." |
| `use_case` | `string:text` | required | default: "recruitment_screening" |
| `no_of_retries` | `integer:integer` | required | default: 1 |
| `retry_delay_hrs` | `number:numeric` | required | default: 0.5 |
| `start_hour` | `string:text` | required | default: "09:00" |
| `end_hour` | `string:text` | required | default: "20:00" |
| `timezone` | `string:text` | required | default: "Asia/Kolkata" |
| `call_priority` | `integer:integer` | required | default: 3 |
| `is_default` | `boolean:boolean` | required | default: false |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |
| `vendor` | `string:text` | required | default: "subverse" |
| `agent_id` | `string:text` | nullable/optional |  |

## call_logs

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `call_type` | `string:text` | required |  |
| `vendor` | `string:text` | nullable/optional |  |
| `vendor_call_id` | `string:text` | nullable/optional |  |
| `called_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `duration_seconds` | `integer:integer` | nullable/optional |  |
| `outcome` | `string:text` | nullable/optional |  |
| `raw_payload` | `unknown:jsonb` | nullable/optional |  |
| `parsed_fields` | `unknown:jsonb` | nullable/optional |  |
| `summary` | `string:text` | nullable/optional |  |
| `called_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `hr_screening_status` | `string:text` | nullable/optional |  |
| `remarks` | `string:text` | nullable/optional |  |

## candidates

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `full_name` | `string:text` | required |  |
| `phone` | `string:text` | nullable/optional |  |
| `email` | `string:text` | nullable/optional |  |
| `source` | `string:text` | required |  |
| `resume_url` | `string:text` | nullable/optional |  |
| `do_not_call` | `boolean:boolean` | nullable/optional | default: false |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `location` | `string:text` | nullable/optional |  |
| `resume_file_name` | `string:text` | nullable/optional |  |
| `resume_uploaded_at` | `string:timestamp with time zone` | nullable/optional |  |
| `resume_uploaded_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `notice_period` | `string:text` | nullable/optional |  |
| `uploaded_at_effective` | `string:timestamp with time zone` | nullable/optional |  |

## exports

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `requested_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `status` | `string:text` | nullable/optional | default: "processing" |
| `download_url` | `string:text` | nullable/optional |  |
| `filters` | `unknown:jsonb` | nullable/optional |  |
| `format` | `string:text` | nullable/optional |  |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `completed_at` | `string:timestamp with time zone` | nullable/optional |  |

## follow_ups

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `scheduled_at` | `string:timestamp with time zone` | required |  |
| `follow_up_type` | `string:text` | required |  |
| `assigned_to` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `vendor` | `string:text` | nullable/optional |  |
| `status` | `string:text` | nullable/optional | default: "pending" |
| `notes` | `string:text` | nullable/optional |  |
| `created_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |

## google_connections

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `user_id` | `string:uuid` | required | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `email` | `string:text` | required |  |
| `access_token_encrypted` | `string:text` | required |  |
| `refresh_token_encrypted` | `string:text` | nullable/optional |  |
| `scope` | `string:text` | nullable/optional |  |
| `token_type` | `string:text` | nullable/optional |  |
| `expiry_date` | `string:timestamp with time zone` | nullable/optional |  |
| `status` | `string:text` | required | default: "active" |
| `sync_cursor` | `string:text` | nullable/optional |  |
| `last_synced_at` | `string:timestamp with time zone` | nullable/optional |  |
| `last_error` | `string:text` | nullable/optional |  |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |

## interview_feedback

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `round` | `string:text` | required |  |
| `interviewer_email` | `string:text` | required |  |
| `interviewer_name` | `string:text` | nullable/optional |  |
| `technical_score` | `integer:integer` | nullable/optional |  |
| `communication_score` | `integer:integer` | nullable/optional |  |
| `culture_fit_score` | `integer:integer` | nullable/optional |  |
| `overall_score` | `integer:integer` | nullable/optional |  |
| `strengths` | `string:text` | nullable/optional |  |
| `concerns` | `string:text` | nullable/optional |  |
| `recommendation` | `string:text` | nullable/optional |  |
| `raw_email_id` | `string:text` | nullable/optional |  |
| `submitted_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |

## interviews

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `round` | `string:text` | required |  |
| `recruiter_user_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `interviewer_user_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `interviewer_email` | `string:text` | required |  |
| `scheduled_at` | `string:timestamp with time zone` | required |  |
| `duration_minutes` | `integer:integer` | required | default: 30 |
| `google_event_id` | `string:text` | nullable/optional |  |
| `google_meet_url` | `string:text` | nullable/optional |  |
| `status` | `string:text` | required | default: "scheduled" |
| `notes` | `string:text` | nullable/optional |  |
| `created_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |

## job_openings

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `title` | `string:text` | required |  |
| `department` | `string:text` | nullable/optional |  |
| `description` | `string:text` | nullable/optional |  |
| `status` | `string:text` | nullable/optional | default: "draft" |
| `custom_stages` | `unknown:jsonb` | nullable/optional |  |
| `created_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `profile_code` | `string:text` | nullable/optional | Note: This is a Foreign Key to `job_profiles.code`.<fk table='job_profiles' column='code'/> |
| `location` | `string:text` | nullable/optional |  |
| `openings_count` | `integer:integer` | required | default: 1 |

## job_profiles

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `code` | `string:text` | required | Note: This is a Primary Key.<pk/> |
| `name` | `string:text` | required |  |
| `is_active` | `boolean:boolean` | required | default: true |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |

## notification_events

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `interview_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `interviews.id`.<fk table='interviews' column='id'/> |
| `notification_type` | `string:text` | required |  |
| `trigger_type` | `string:text` | required |  |
| `recipient_email` | `string:text` | nullable/optional |  |
| `sender_user_id` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `sender_email` | `string:text` | nullable/optional |  |
| `status` | `string:text` | required | default: "pending" |
| `retry_count` | `integer:integer` | required | default: 0 |
| `last_error` | `string:text` | nullable/optional |  |
| `metadata` | `unknown:jsonb` | required |  |
| `sent_at` | `string:timestamp with time zone` | nullable/optional |  |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |

## settings

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `key` | `string:text` | required |  |
| `value` | `string:text` | nullable/optional |  |
| `updated_at` | `string:timestamp with time zone` | required | default: "now()" |

## source_channels

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `name` | `string:text` | required | Note: This is a Primary Key.<pk/> |
| `is_active` | `boolean:boolean` | required | default: true |
| `created_at` | `string:timestamp with time zone` | required | default: "now()" |

## stage_history

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `application_id` | `string:uuid` | required | Note: This is a Foreign Key to `applications.id`.<fk table='applications' column='id'/> |
| `from_stage` | `string:text` | nullable/optional |  |
| `to_stage` | `string:text` | required |  |
| `changed_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `reason` | `string:text` | nullable/optional |  |
| `changed_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |

## support_tickets

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `title` | `string:text` | required |  |
| `description` | `string:text` | nullable/optional |  |
| `status` | `string:text` | nullable/optional | default: "open" |
| `priority` | `string:text` | nullable/optional | default: "medium" |
| `created_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `assigned_to` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `updated_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `resolution` | `string:text` | nullable/optional |  |
| `resolved_at` | `string:timestamp with time zone` | nullable/optional |  |
| `category` | `string:text` | nullable/optional | default: "general" |

## users

| Column | Type | Nullable/required | Notes |
| --- | --- | --- | --- |
| `id` | `string:uuid` | required | Note: This is a Primary Key.<pk/>; default: "gen_random_uuid()" |
| `firebase_uid` | `string:text` | nullable/optional |  |
| `name` | `string:text` | required |  |
| `email` | `string:text` | required |  |
| `role` | `string:text` | nullable/optional | default: "recruiter" |
| `created_at` | `string:timestamp with time zone` | nullable/optional | default: "now()" |
| `password_hash` | `string:text` | nullable/optional |  |
| `status` | `string:text` | nullable/optional | default: "active" |
| `google_sub` | `string:text` | nullable/optional |  |
| `google_hosted_domain` | `string:text` | nullable/optional |  |
| `avatar_url` | `string:text` | nullable/optional |  |
| `last_login_at` | `string:timestamp with time zone` | nullable/optional |  |
| `approved_at` | `string:timestamp with time zone` | nullable/optional |  |
| `approved_by` | `string:uuid` | nullable/optional | Note: This is a Foreign Key to `users.id`.<fk table='users' column='id'/> |
| `can_interview` | `boolean:boolean` | required | default: false |

