DROP TABLE `app_meta`;
--> statement-breakpoint
CREATE TABLE `app_meta` (
	`id` integer PRIMARY KEY NOT NULL,
	`dataset_id` text NOT NULL,
	`token_key` text NOT NULL,
	CONSTRAINT "app_meta_singleton" CHECK("app_meta"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `career_direction` (
	`id` text PRIMARY KEY NOT NULL,
	`text` text,
	`revision` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "career_direction_singleton" CHECK("career_direction"."id" = 'career_direction'),
	CONSTRAINT "career_direction_text_length" CHECK("career_direction"."text" is null or length("career_direction"."text") <= 1000)
);
--> statement-breakpoint
CREATE TABLE `commitment_goals` (
	`commitment_id` integer NOT NULL,
	`goal_id` integer NOT NULL,
	PRIMARY KEY(`commitment_id`, `goal_id`),
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `commitment_periods` (
	`commitment_id` integer NOT NULL,
	`period_id` integer NOT NULL,
	PRIMARY KEY(`commitment_id`, `period_id`),
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`period_id`) REFERENCES `periods`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `commitment_resources` (
	`commitment_id` integer NOT NULL,
	`resource_id` integer NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`commitment_id`, `resource_id`),
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "commitment_resources_role" CHECK("commitment_resources"."role" in ('main', 'supporting'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `commitment_resources_one_main` ON `commitment_resources` (`commitment_id`) WHERE "commitment_resources"."role" = 'main';--> statement-breakpoint
CREATE TABLE `commitment_topics` (
	`commitment_id` integer NOT NULL,
	`topic_id` integer NOT NULL,
	PRIMARY KEY(`commitment_id`, `topic_id`),
	FOREIGN KEY (`commitment_id`) REFERENCES `commitments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`topic_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `commitments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`type` text NOT NULL,
	`state` text DEFAULT 'planned' NOT NULL,
	`scope` text,
	`resume_note` text,
	`workload` text,
	`started_date` text,
	`finished_date` text,
	`course_code` text,
	`credits` integer,
	`revision` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "commitments_type" CHECK("commitments"."type" in ('university_course', 'course', 'certification', 'reading', 'video', 'practice', 'project')),
	CONSTRAINT "commitments_state" CHECK("commitments"."state" in ('planned', 'active', 'paused', 'completed', 'dropped')),
	CONSTRAINT "commitments_workload" CHECK("commitments"."workload" is null or "commitments"."workload" in ('light', 'medium', 'heavy')),
	CONSTRAINT "commitments_title_length" CHECK(length("commitments"."title") between 1 and 140),
	CONSTRAINT "commitments_title_single_line" CHECK(instr(title, char(10)) = 0 and instr(title, char(13)) = 0),
	CONSTRAINT "commitments_scope_length" CHECK("commitments"."scope" is null or length("commitments"."scope") <= 280),
	CONSTRAINT "commitments_scope_single_line" CHECK("commitments"."scope" is null or (instr(scope, char(10)) = 0 and instr(scope, char(13)) = 0)),
	CONSTRAINT "commitments_resume_note_length" CHECK("commitments"."resume_note" is null or length("commitments"."resume_note") <= 280),
	CONSTRAINT "commitments_resume_note_single_line" CHECK("commitments"."resume_note" is null or (instr(resume_note, char(10)) = 0 and instr(resume_note, char(13)) = 0)),
	CONSTRAINT "commitments_course_code_length" CHECK("commitments"."course_code" is null or length("commitments"."course_code") <= 16),
	CONSTRAINT "commitments_course_code_single_line" CHECK("commitments"."course_code" is null or (instr(course_code, char(10)) = 0 and instr(course_code, char(13)) = 0)),
	CONSTRAINT "commitments_credits_range" CHECK("commitments"."credits" is null or (typeof("commitments"."credits") = 'integer' and "commitments"."credits" between 0 and 9900)),
	CONSTRAINT "commitments_finished_date_state" CHECK("commitments"."finished_date" is null or "commitments"."state" in ('completed', 'dropped')),
	CONSTRAINT "commitments_course_details_university_only" CHECK("commitments"."type" = 'university_course' or ("commitments"."course_code" is null and "commitments"."credits" is null)),
	CONSTRAINT "commitments_date_order" CHECK("commitments"."started_date" is null or "commitments"."finished_date" is null or "commitments"."started_date" <= "commitments"."finished_date")
);
--> statement-breakpoint
CREATE TABLE `evaluations` (
	`resource_id` integer PRIMARY KEY NOT NULL,
	`review_date` text NOT NULL,
	`verdict` text NOT NULL,
	`prerequisites` text NOT NULL,
	`overlap` text NOT NULL,
	`cost_time` text NOT NULL,
	`inspected` text NOT NULL,
	`not_inspected` text NOT NULL,
	`revisit` text,
	FOREIGN KEY (`resource_id`) REFERENCES `resources`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "evaluations_verdict_length" CHECK(length("evaluations"."verdict") <= 280),
	CONSTRAINT "evaluations_prerequisites_length" CHECK(length("evaluations"."prerequisites") <= 280),
	CONSTRAINT "evaluations_overlap_length" CHECK(length("evaluations"."overlap") <= 280),
	CONSTRAINT "evaluations_cost_time_length" CHECK(length("evaluations"."cost_time") <= 280),
	CONSTRAINT "evaluations_not_inspected_length" CHECK(length("evaluations"."not_inspected") <= 280),
	CONSTRAINT "evaluations_revisit_length" CHECK("evaluations"."revisit" is null or length("evaluations"."revisit") <= 280),
	CONSTRAINT "evaluations_inspected_shape" CHECK(json_valid("evaluations"."inspected") and json_type("evaluations"."inspected") = 'array' and json_array_length("evaluations"."inspected") <= 5)
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`specific` text NOT NULL,
	`measurable` text NOT NULL,
	`achievable` text NOT NULL,
	`relevant` text NOT NULL,
	`target_timeframe` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "goals_title_length" CHECK(length("goals"."title") between 1 and 140),
	CONSTRAINT "goals_title_single_line" CHECK(instr(title, char(10)) = 0 and instr(title, char(13)) = 0),
	CONSTRAINT "goals_specific_length" CHECK(length("goals"."specific") <= 280),
	CONSTRAINT "goals_specific_single_line" CHECK(instr(specific, char(10)) = 0 and instr(specific, char(13)) = 0),
	CONSTRAINT "goals_measurable_length" CHECK(length("goals"."measurable") <= 280),
	CONSTRAINT "goals_measurable_single_line" CHECK(instr(measurable, char(10)) = 0 and instr(measurable, char(13)) = 0),
	CONSTRAINT "goals_achievable_length" CHECK(length("goals"."achievable") <= 280),
	CONSTRAINT "goals_achievable_single_line" CHECK(instr(achievable, char(10)) = 0 and instr(achievable, char(13)) = 0),
	CONSTRAINT "goals_relevant_length" CHECK(length("goals"."relevant") <= 280),
	CONSTRAINT "goals_relevant_single_line" CHECK(instr(relevant, char(10)) = 0 and instr(relevant, char(13)) = 0),
	CONSTRAINT "goals_target_timeframe_length" CHECK(length("goals"."target_timeframe") <= 280),
	CONSTRAINT "goals_target_timeframe_single_line" CHECK(instr(target_timeframe, char(10)) = 0 and instr(target_timeframe, char(13)) = 0)
);
--> statement-breakpoint
CREATE TABLE `periods` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`university` integer DEFAULT 0 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "periods_name_length" CHECK(length(trim("periods"."name")) between 1 and 100),
	CONSTRAINT "periods_name_single_line" CHECK(instr(name, char(10)) = 0 and instr(name, char(13)) = 0),
	CONSTRAINT "periods_date_order" CHECK("periods"."end_date" >= "periods"."start_date"),
	CONSTRAINT "periods_university_flag" CHECK("periods"."university" in (0, 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `periods_name_unique` ON `periods` ("name" COLLATE NOCASE);--> statement-breakpoint
CREATE TABLE `resources` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text,
	`url` text,
	`note` text,
	`saved_date` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	CONSTRAINT "resources_title_or_url" CHECK("resources"."title" is not null or "resources"."url" is not null),
	CONSTRAINT "resources_title_length" CHECK("resources"."title" is null or length("resources"."title") between 1 and 200),
	CONSTRAINT "resources_title_single_line" CHECK("resources"."title" is null or (instr(title, char(10)) = 0 and instr(title, char(13)) = 0)),
	CONSTRAINT "resources_url_length" CHECK("resources"."url" is null or length("resources"."url") between 1 and 2048),
	CONSTRAINT "resources_note_length" CHECK("resources"."note" is null or length("resources"."note") <= 280),
	CONSTRAINT "resources_note_single_line" CHECK("resources"."note" is null or (instr(note, char(10)) = 0 and instr(note, char(13)) = 0))
);
--> statement-breakpoint
CREATE INDEX `resources_url_index` ON `resources` (`url`);--> statement-breakpoint
CREATE TABLE `topics` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`parent_id` integer,
	`name` text NOT NULL,
	`proficiency` text,
	`revision` integer DEFAULT 1 NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `topics`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "topics_name_length" CHECK(length(trim("topics"."name")) between 1 and 100),
	CONSTRAINT "topics_name_single_line" CHECK(instr(name, char(10)) = 0 and instr(name, char(13)) = 0),
	CONSTRAINT "topics_proficiency" CHECK("topics"."proficiency" is null or "topics"."proficiency" in ('none', 'beginner', 'intermediate', 'advanced', 'expert'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `topics_parent_name_unique` ON `topics` (coalesce("parent_id", 0), "name" COLLATE NOCASE);