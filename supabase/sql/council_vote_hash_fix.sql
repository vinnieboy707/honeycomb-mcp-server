-- PURPOSE: Supabase schema or function council vote hash fix for honeycomb-mcp-server.
-- The two hash functions with the right call. Run after council_vote.sql.
--
-- council_vote.sql used digest(convert_to(...), 'sha256'). pgcrypto lives in
-- the extensions schema, so the name digest was not on the search path and
-- the first real insert failed with 42883. sha256() is built in and needs no
-- extension. The live database now holds the version below.

create or replace function public.council_prop_hash(p_prev text, p jsonb)
returns text language sql immutable as $$
  select encode(sha256(convert_to(
    coalesce(p_prev,'GENESIS') || '|' ||
    array_to_string(array[
      'kind='          || coalesce(p->>'kind',''),
      'title='         || coalesce(p->>'title',''),
      'detail='        || coalesce(p->>'detail',''),
      'requested_by='  || coalesce(p->>'requested_by',''),
      'target_cell='   || coalesce(p->>'target_cell',''),
      'target_chain='  || coalesce(p->>'target_chain',''),
      'target_path='   || coalesce(p->>'target_path',''),
      'target_contract=' || coalesce(p->>'target_contract',''),
      'change_hash='   || coalesce(p->>'change_hash',''),
      'voter_count='   || coalesce(p->>'voter_count',''),
      'rule='          || coalesce(p->>'rule',''),
      'votes_needed='  || coalesce(p->>'votes_needed',''),
      'closes_at='     || coalesce(p->>'closes_at',''),
      'ts='            || coalesce(p->>'ts','')
    ], '|'), 'UTF8')), 'hex');
$$;

create or replace function public.council_vote_hash(p_prev text, p jsonb)
returns text language sql immutable as $$
  select encode(sha256(convert_to(
    coalesce(p_prev,'GENESIS') || '|' ||
    array_to_string(array[
      'proposal_id=' || coalesce(p->>'proposal_id',''),
      'cell='        || coalesce(p->>'cell',''),
      'vote='        || coalesce(p->>'vote',''),
      'reason='      || coalesce(p->>'reason',''),
      'ts='          || coalesce(p->>'ts','')
    ], '|'), 'UTF8')), 'hex');
$$;
