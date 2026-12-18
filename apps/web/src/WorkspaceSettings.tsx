import { FormEvent, useEffect, useState } from 'react';
import {
  Badge,
  Box,
  Button,
  Card,
  Flex,
  Heading,
  Select,
  Text,
  TextField,
  Tooltip,
} from '@radix-ui/themes';
import {
  Auth,
  AuthUser,
  updateProfile,
  MemberRole,
  WorkspaceMember,
  addMember,
  removeMember,
  updateMemberRole,
} from './api';

type Props = {
  auth: Auth;
  currentUserRole: MemberRole;
  members: WorkspaceMember[];
  onChanged: (members: WorkspaceMember[], currentUserRole: MemberRole) => void;
  onNotice: (notice: string) => void;
  onProfileChanged: (user: AuthUser) => void;
};

export function WorkspaceSettings({
  auth,
  currentUserRole,
  members,
  onChanged,
  onNotice,
  onProfileChanged,
}: Props) {
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState(auth.user?.username || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => { setUsername(auth.user?.username || ''); }, [auth.user?.username]);

  async function handleSaveProfile(event: FormEvent) {
    event.preventDefault();
    setSavingProfile(true);
    onNotice('');
    try {
      const user = await updateProfile(auth, username);
      onProfileChanged(user);
      onNotice('Username saved. You can sign in with your username or email.');
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Could not save username');
    } finally {
      setSavingProfile(false);
    }
  }
  const [role, setRole] = useState<Exclude<MemberRole, 'owner'>>('member');
  const [busyUserId, setBusyUserId] = useState<string>();
  const [submitting, setSubmitting] = useState(false);
  const canManageMembers = !auth.demo && ['owner', 'admin'].includes(currentUserRole);
  const canManageRoles = !auth.demo && currentUserRole === 'owner';

  async function handleAddMember(event: FormEvent) {
    event.preventDefault();

    if (!email.trim()) {
      return;
    }

    setSubmitting(true);

    try {
      const response = await addMember(auth, email.trim(), role);
      onChanged(response.members, response.currentUserRole);
      setEmail('');
      setRole('member');
      onNotice(`${email.trim()} was added to the workspace.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Could not add member');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRoleChange(member: WorkspaceMember, nextRole: MemberRole) {
    setBusyUserId(member.user_id);

    try {
      const response = await updateMemberRole(auth, member.user_id, nextRole);
      onChanged(response.members, response.currentUserRole);
      onNotice(`${member.username || member.email} is now ${nextRole}.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Could not update role');
    } finally {
      setBusyUserId(undefined);
    }
  }

  async function handleRemove(member: WorkspaceMember) {
    setBusyUserId(member.user_id);

    try {
      const response = await removeMember(auth, member.user_id);
      onChanged(response.members, response.currentUserRole);
      onNotice(`${member.username || member.email} was removed.`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Could not remove member');
    } finally {
      setBusyUserId(undefined);
    }
  }

  return (
    <Flex direction="column" gap="4">
      <Card size="2">
        <Heading as="h2" size="3">{auth.demo ? 'Demo visitor' : 'Your account'}</Heading>
        <Text as="p" size="2" color="gray" mt="2">{auth.user?.email}</Text>
        {auth.demo ? <Text as="p" size="2" color="gray" mt="2">This is a sample team. Create your own workspace to edit your profile and add teammates.</Text> : <form onSubmit={handleSaveProfile}>
          <Flex direction="column" gap="2" mt="3">
            <label htmlFor="profile-username"><Text size="2" weight="medium">Username</Text></label>
            <TextField.Root>
              <TextField.Input
                id="profile-username"
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                minLength={3}
                maxLength={30}
                pattern="[a-zA-Z0-9_.\-]+"
                aria-describedby="profile-username-help"
                required
              />
            </TextField.Root>
            <Text id="profile-username-help" size="1" color="gray">3–30 letters, numbers, dots, underscores, or hyphens. Use your username or email to sign in.</Text>
            <Button type="submit" disabled={savingProfile || username.trim() === (auth.user?.username || '')}>{savingProfile ? 'Saving…' : 'Save username'}</Button>
          </Flex>
        </form>}
      </Card>
      <Card size="2">
        <Flex align="start" justify="between" gap="3">
          <Box>
            <Heading as="h2" size="3">
              Workspace
            </Heading>
            <Text size="2" color="gray">
              Members and roles
            </Text>
          </Box>
          <Badge color={roleColor(currentUserRole)}>{currentUserRole}</Badge>
        </Flex>

        {canManageMembers && (
          <form onSubmit={handleAddMember}>
            <Flex direction="column" gap="2" mt="4">
              <label htmlFor="member-email"><Text size="2" weight="medium">Invite by email</Text></label>
              <TextField.Root>
                <TextField.Input
                  id="member-email"
                  type="email"
                  required
                  placeholder="teammate@example.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </TextField.Root>

              <Flex gap="2">
                <Select.Root
                  value={role}
                  onValueChange={(value) => setRole(value as Exclude<MemberRole, 'owner'>)}
                >
                  <Select.Trigger aria-label="New member role" style={{ flex: 1 }} />
                  <Select.Content>
                    <Select.Item value="member">member</Select.Item>
                    {currentUserRole === 'owner' && <Select.Item value="admin">admin</Select.Item>}
                  </Select.Content>
                </Select.Root>

                <Button type="submit" disabled={submitting || !email.trim()}>
                  Add
                </Button>
              </Flex>
            </Flex>
          </form>
        )}

        <Flex direction="column" gap="3" mt="4">
          {members.map((member) => (
            <Flex key={member.user_id} align="center" gap="3" wrap="wrap">
              <Box style={{ flex: 1, minWidth: 120 }}>
                <Tooltip content={member.email}>
                  <Text as="div" className="truncate" tabIndex={0} size="2" weight="bold" style={{ display: 'block' }}>
                    {member.username || member.email}
                  </Text>
                </Tooltip>
                {member.username && <Text as="div" size="1" color="gray" className="truncate">{member.email}</Text>}
              </Box>

              {canManageRoles ? (
                <Select.Root
                  value={member.role}
                  onValueChange={(value) => handleRoleChange(member, value as MemberRole)}
                  disabled={busyUserId === member.user_id}
                >
                  <Select.Trigger aria-label={`Role for ${member.username || member.email}`} style={{ width: 104 }} />
                  <Select.Content>
                    <Select.Item value="owner">owner</Select.Item>
                    <Select.Item value="admin">admin</Select.Item>
                    <Select.Item value="member">member</Select.Item>
                  </Select.Content>
                </Select.Root>
              ) : (
                <Badge color={roleColor(member.role)}>{member.role}</Badge>
              )}

              {canManageMembers && member.role !== 'owner' && (
                <Button
                  type="button"
                  size="1"
                  variant="soft"
                  color="red"
                  disabled={busyUserId === member.user_id}
                  onClick={() => handleRemove(member)}
                >
                  Remove
                </Button>
              )}
            </Flex>
          ))}
        </Flex>
      </Card>
    </Flex>
  );
}

function roleColor(role: MemberRole) {
  if (role === 'owner') return 'violet';
  if (role === 'admin') return 'blue';
  return 'gray';
}
