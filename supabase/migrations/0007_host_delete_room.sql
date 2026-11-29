-- Host may destroy its room (cascade deletes players/hands/votes via FK).
create policy "host deletes room" on rooms for delete
using (auth.uid() = host_id);
