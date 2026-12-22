-- The first way into Demo Exports: an invitation for its made-up Super Admin. The link itself is not here, only its
-- fingerprint, which can't be turned back into the link. It works once, within 7 days of this change.
select app.create_invitation(user_id, 'bbbf52c9ceebbf4bf1c94c0981cb734c101a92aa544b588ecf0422b2a1586ef9', null)
from public.user_logins where username = 'arjun.m';
