


SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE EXTENSION IF NOT EXISTS "pg_stat_statements" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "pgcrypto" WITH SCHEMA "extensions";






CREATE EXTENSION IF NOT EXISTS "supabase_vault" WITH SCHEMA "vault";






CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA "extensions";





SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "public"."app_settings" (
    "key" "text" NOT NULL,
    "value" "jsonb" NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "updated_by" bigint
);


ALTER TABLE "public"."app_settings" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."instance_versions" (
    "id" bigint NOT NULL,
    "instance_code" integer NOT NULL,
    "version" "text" NOT NULL,
    "channel" "text" NOT NULL,
    "github_asset_id" bigint NOT NULL,
    "sha256" "text" NOT NULL,
    "size" bigint NOT NULL,
    "created_by" bigint,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "loader_version" "text",
    "revision" integer DEFAULT 0 NOT NULL,
    "updated_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "changelog_asset_id" bigint,
    CONSTRAINT "instance_versions_channel_check" CHECK (("channel" = ANY (ARRAY['stable'::"text", 'testing'::"text"])))
);


ALTER TABLE "public"."instance_versions" OWNER TO "postgres";


ALTER TABLE "public"."instance_versions" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."instance_versions_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."instances" (
    "code" integer NOT NULL,
    "name" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "mc_version" "text",
    "loader" "text",
    "loader_version" "text",
    CONSTRAINT "instances_loader_check" CHECK (("loader" = ANY (ARRAY['fabric'::"text", 'neoforge'::"text"])))
);


ALTER TABLE "public"."instances" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."support_messages" (
    "id" bigint NOT NULL,
    "user_id" bigint,
    "username" "text" NOT NULL,
    "message" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "read_at" timestamp with time zone,
    "read_by_name" "text",
    "role" "text" DEFAULT 'player'::"text" NOT NULL,
    "type" "text" DEFAULT 'Comentario/Idea'::"text" NOT NULL,
    "ip_hash" "text",
    "type_detail" "text",
    "log" "text",
    "has_log" boolean GENERATED ALWAYS AS (("log" IS NOT NULL)) STORED,
    CONSTRAINT "support_messages_message_check" CHECK ((("char_length"("message") >= 3) AND ("char_length"("message") <= 1000))),
    CONSTRAINT "support_messages_type_check" CHECK (("type" = ANY (ARRAY['Solicitud'::"text", 'Reporte de Bugs'::"text", 'Pregunta'::"text", 'Comentario/Idea'::"text", 'Reporte de Jugador'::"text", 'Otro'::"text"]))),
    CONSTRAINT "support_messages_type_detail_check" CHECK ((("type_detail" IS NULL) OR ("char_length"("type_detail") <= 60)))
);


ALTER TABLE "public"."support_messages" OWNER TO "postgres";


ALTER TABLE "public"."support_messages" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."support_messages_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" bigint NOT NULL,
    "username" "text" NOT NULL,
    "username_lower" "text" GENERATED ALWAYS AS ("lower"("username")) STORED,
    "password_hash" "text" NOT NULL,
    "role" "text" DEFAULT 'player'::"text" NOT NULL,
    "active" boolean DEFAULT true NOT NULL,
    "failed_attempts" integer DEFAULT 0 NOT NULL,
    "locked_until" timestamp with time zone,
    "minecraft_uuid" "text",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "last_login" timestamp with time zone,
    "last_seen" timestamp with time zone,
    "avatar_v" bigint,
    CONSTRAINT "users_role_check" CHECK (("role" = ANY (ARRAY['player'::"text", 'beta'::"text", 'moderator'::"text"]))),
    CONSTRAINT "users_username_check" CHECK (("username" ~ '^[A-Za-z0-9_]{3,16}$'::"text"))
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE "public"."users" ALTER COLUMN "id" ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME "public"."users_id_seq"
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);



ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_pkey" PRIMARY KEY ("key");



ALTER TABLE ONLY "public"."instance_versions"
    ADD CONSTRAINT "instance_versions_instance_code_version_key" UNIQUE ("instance_code", "version");



ALTER TABLE ONLY "public"."instance_versions"
    ADD CONSTRAINT "instance_versions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."instances"
    ADD CONSTRAINT "instances_pkey" PRIMARY KEY ("code");



ALTER TABLE ONLY "public"."support_messages"
    ADD CONSTRAINT "support_messages_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_username_lower_key" UNIQUE ("username_lower");



CREATE INDEX "support_messages_ip_idx" ON "public"."support_messages" USING "btree" ("ip_hash", "created_at" DESC) WHERE ("ip_hash" IS NOT NULL);



CREATE INDEX "support_messages_unread_idx" ON "public"."support_messages" USING "btree" ("created_at" DESC) WHERE ("read_at" IS NULL);



CREATE INDEX "support_messages_user_idx" ON "public"."support_messages" USING "btree" ("user_id", "created_at" DESC);



CREATE INDEX "users_last_seen_idx" ON "public"."users" USING "btree" ("last_seen" DESC) WHERE ("last_seen" IS NOT NULL);



ALTER TABLE ONLY "public"."app_settings"
    ADD CONSTRAINT "app_settings_updated_by_fkey" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."instance_versions"
    ADD CONSTRAINT "instance_versions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."instance_versions"
    ADD CONSTRAINT "instance_versions_instance_code_fkey" FOREIGN KEY ("instance_code") REFERENCES "public"."instances"("code") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."support_messages"
    ADD CONSTRAINT "support_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE "public"."app_settings" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."instance_versions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."instances" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."support_messages" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;




ALTER PUBLICATION "supabase_realtime" OWNER TO "postgres";


GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";





































































































































































GRANT ALL ON TABLE "public"."app_settings" TO "anon";
GRANT ALL ON TABLE "public"."app_settings" TO "authenticated";
GRANT ALL ON TABLE "public"."app_settings" TO "service_role";



GRANT ALL ON TABLE "public"."instance_versions" TO "anon";
GRANT ALL ON TABLE "public"."instance_versions" TO "authenticated";
GRANT ALL ON TABLE "public"."instance_versions" TO "service_role";



GRANT ALL ON SEQUENCE "public"."instance_versions_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."instance_versions_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."instance_versions_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."instances" TO "anon";
GRANT ALL ON TABLE "public"."instances" TO "authenticated";
GRANT ALL ON TABLE "public"."instances" TO "service_role";



GRANT ALL ON TABLE "public"."support_messages" TO "anon";
GRANT ALL ON TABLE "public"."support_messages" TO "authenticated";
GRANT ALL ON TABLE "public"."support_messages" TO "service_role";



GRANT ALL ON SEQUENCE "public"."support_messages_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."support_messages_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."support_messages_id_seq" TO "service_role";



GRANT ALL ON TABLE "public"."users" TO "anon";
GRANT ALL ON TABLE "public"."users" TO "authenticated";
GRANT ALL ON TABLE "public"."users" TO "service_role";



GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "anon";
GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "authenticated";
GRANT ALL ON SEQUENCE "public"."users_id_seq" TO "service_role";









ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";































