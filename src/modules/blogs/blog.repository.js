import { getPool } from '../../config/db.js';

/**
 * ---------------------------------------------------------------------------
 * 1. Category Repository Methods
 * ---------------------------------------------------------------------------
 */

export async function findCategoryById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    'SELECT * FROM blog_categories WHERE id = ? LIMIT 1',
    [Number(id)]
  );
  return rows[0] || null;
}

export async function findCategoryBySlug(slug, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    'SELECT * FROM blog_categories WHERE slug = ? LIMIT 1',
    [slug.trim().toLowerCase()]
  );
  return rows[0] || null;
}

export async function listCategories(includeInactive = false, connection = null) {
  const db = connection || getPool();
  let sql = `
    SELECT bc.*, COALESCE(bc_counts.blog_count, 0) AS blog_count
    FROM blog_categories bc
    LEFT JOIN (
      SELECT category_id, COUNT(*) AS blog_count
      FROM blogs
      WHERE status = 'published'
        AND (published_at <= NOW() OR published_at IS NULL)
        AND deleted_at IS NULL
        AND category_id IS NOT NULL
      GROUP BY category_id
    ) bc_counts ON bc_counts.category_id = bc.id
  `;
  const params = [];
  if (!includeInactive) {
    sql += ' WHERE bc.is_active = 1 ';
  }
  sql += ' ORDER BY bc.display_order ASC, bc.name ASC';

  const [rows] = await db.query(sql, params);
  return rows.map(r => ({
    ...r,
    blog_count: Number(r.blog_count || 0),
    is_active: Boolean(r.is_active),
  }));
}

export async function createCategory(data, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO blog_categories (name, slug, description, icon_url, display_order, is_active)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      data.name,
      data.slug,
      data.description || null,
      data.icon_url || null,
      data.display_order || 0,
      data.is_active !== undefined ? (data.is_active ? 1 : 0) : 1,
    ]
  );
  return findCategoryById(result.insertId, connection);
}

export async function updateCategory(id, data, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  if (data.name !== undefined) { fields.push('name = ?'); params.push(data.name); }
  if (data.slug !== undefined) { fields.push('slug = ?'); params.push(data.slug); }
  if (data.description !== undefined) { fields.push('description = ?'); params.push(data.description); }
  if (data.icon_url !== undefined) { fields.push('icon_url = ?'); params.push(data.icon_url); }
  if (data.display_order !== undefined) { fields.push('display_order = ?'); params.push(data.display_order); }
  if (data.is_active !== undefined) { fields.push('is_active = ?'); params.push(data.is_active ? 1 : 0); }

  if (fields.length === 0) return findCategoryById(id, connection);

  params.push(Number(id));
  await db.query(`UPDATE blog_categories SET ${fields.join(', ')} WHERE id = ?`, params);
  return findCategoryById(id, connection);
}

export async function deleteCategory(id, connection = null) {
  const db = connection || getPool();
  await db.query('DELETE FROM blog_categories WHERE id = ?', [Number(id)]);
  return true;
}

/**
 * ---------------------------------------------------------------------------
 * 2. Tag Repository Methods
 * ---------------------------------------------------------------------------
 */

export async function findTagBySlug(slug, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query('SELECT * FROM blog_tags WHERE slug = ? LIMIT 1', [slug.trim().toLowerCase()]);
  return rows[0] || null;
}

export async function findOrCreateTags(tagNames = [], connection = null) {
  if (!tagNames || tagNames.length === 0) return [];
  const db = connection || getPool();
  const tagIds = [];

  for (const rawName of tagNames) {
    const cleanName = rawName.trim();
    if (!cleanName) continue;
    const cleanSlug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

    const [existing] = await db.query(
      'SELECT id FROM blog_tags WHERE slug = ? OR name = ? LIMIT 1',
      [cleanSlug, cleanName]
    );

    if (existing.length > 0) {
      tagIds.push(existing[0].id);
    } else {
      const [insertResult] = await db.query(
        'INSERT INTO blog_tags (name, slug) VALUES (?, ?)',
        [cleanName, cleanSlug]
      );
      tagIds.push(insertResult.insertId);
    }
  }

  return tagIds;
}

export async function getTagsForBlog(blogId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT bt.id, bt.name, bt.slug
     FROM blog_tags bt
     JOIN blog_tag_relations btr ON btr.tag_id = bt.id
     WHERE btr.blog_id = ?
     ORDER BY bt.name ASC`,
    [Number(blogId)]
  );
  return rows;
}

export async function setTagsForBlog(blogId, tagIds = [], connection = null) {
  const db = connection || getPool();
  await db.query('DELETE FROM blog_tag_relations WHERE blog_id = ?', [Number(blogId)]);
  if (tagIds.length === 0) return;

  const values = tagIds.map(tId => [Number(blogId), Number(tId)]);
  await db.query(
    'INSERT IGNORE INTO blog_tag_relations (blog_id, tag_id) VALUES ?',
    [values]
  );
}

export async function listPopularTags(limit = 20, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT bt.id, bt.name, bt.slug, COUNT(btr.blog_id) AS blog_count
     FROM blog_tags bt
     JOIN blog_tag_relations btr ON btr.tag_id = bt.id
     JOIN blogs b ON b.id = btr.blog_id 
       AND b.status = 'published' 
       AND (b.published_at <= NOW() OR b.published_at IS NULL)
       AND b.deleted_at IS NULL
     GROUP BY bt.id, bt.name, bt.slug
     ORDER BY blog_count DESC, bt.name ASC
     LIMIT ?`,
    [Number(limit)]
  );
  return rows.map(r => ({ ...r, blog_count: Number(r.blog_count) }));
}

export async function listAdminTags(params = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(100, Number(params.limit || 20)));
  const offset = (page - 1) * limit;

  let where = '';
  const queryParams = [];
  if (params.search && params.search.trim()) {
    where = 'WHERE bt.name LIKE ? OR bt.slug LIKE ?';
    const t = `%${params.search.trim()}%`;
    queryParams.push(t, t);
  }

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM blog_tags bt ${where}`,
    queryParams
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `SELECT bt.id, bt.name, bt.slug, bt.created_at, COUNT(btr.blog_id) AS blog_count
     FROM blog_tags bt
     LEFT JOIN blog_tag_relations btr ON btr.tag_id = bt.id
     ${where}
     GROUP BY bt.id, bt.name, bt.slug, bt.created_at
     ORDER BY bt.name ASC
     LIMIT ? OFFSET ?`,
    [...queryParams, limit, offset]
  );

  return {
    items: rows.map(r => ({
      ...r,
      blog_count: Number(r.blog_count || 0),
      created_at: toIsoOrNull(r.created_at) ?? String(r.created_at),
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function findTagById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT bt.id, bt.name, bt.slug, bt.created_at, COUNT(btr.blog_id) AS blog_count
     FROM blog_tags bt
     LEFT JOIN blog_tag_relations btr ON btr.tag_id = bt.id
     WHERE bt.id = ?
     GROUP BY bt.id, bt.name, bt.slug, bt.created_at
     LIMIT 1`,
    [Number(id)]
  );
  if (!rows[0]) return null;
  return {
    ...rows[0],
    blog_count: Number(rows[0].blog_count || 0),
    created_at: toIsoOrNull(rows[0].created_at) ?? String(rows[0].created_at),
  };
}

export async function createTag({ name, slug = null }, connection = null) {
  const db = connection || getPool();
  const cleanName = name.trim();
  const cleanSlug = (slug || cleanName).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const [res] = await db.query(
    'INSERT INTO blog_tags (name, slug) VALUES (?, ?)',
    [cleanName, cleanSlug]
  );
  return { id: res.insertId, name: cleanName, slug: cleanSlug };
}

export async function updateTag(id, data, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const values = [];
  if (data.name) {
    fields.push('name = ?');
    values.push(data.name.trim());
  }
  if (data.slug) {
    fields.push('slug = ?');
    values.push(data.slug.trim().toLowerCase());
  }
  if (fields.length > 0) {
    values.push(Number(id));
    await db.query(`UPDATE blog_tags SET ${fields.join(', ')} WHERE id = ?`, values);
  }
  return await findTagById(id, connection);
}

export async function deleteTag(id, connection = null) {
  const db = connection || getPool();
  await db.query('DELETE FROM blog_tags WHERE id = ?', [Number(id)]);
  return true;
}

/**
 * ---------------------------------------------------------------------------
 * 3. Blog Article Repository Methods
 * ---------------------------------------------------------------------------
 */

const BLOG_BASE_SELECT = `
  SELECT 
    b.id,
    b.title,
    b.slug,
    b.excerpt,
    b.content,
    b.featured_image,
    b.featured_image_alt,
    b.category_id,
    bc.name AS category_name,
    bc.slug AS category_slug,
    b.author_id,
    b.author_type,
    b.author_name_snapshot,
    b.instructor_id,
    u.name AS author_name,
    u.email AS author_email,
    u.avatar_url AS author_avatar,
    COALESCE(ins.name, ins_u.name) AS instructor_name,
    COALESCE(ins.designation, ins_u.designation) AS instructor_designation,
    COALESCE(ins.photo_url, ins_u.photo_url) AS instructor_photo,
    b.status,
    b.is_featured,
    b.reading_time_minutes,
    b.view_count,
    b.share_count,
    b.published_at,
    b.scheduled_publish_at,
    b.reviewed_by,
    rev.name AS reviewer_name,
    b.reviewed_at,
    b.rejection_reason,
    b.seo_title,
    b.seo_description,
    b.seo_keywords,
    b.canonical_url,
    b.og_image_url,
    b.created_at,
    b.updated_at,
    b.deleted_at
  FROM blogs b
  LEFT JOIN blog_categories bc ON bc.id = b.category_id
  LEFT JOIN users u ON u.id = b.author_id
  LEFT JOIN instructors ins ON ins.id = b.instructor_id
  LEFT JOIN instructors ins_u ON b.instructor_id IS NULL AND b.author_type = 'instructor' AND ins_u.user_id = b.author_id
  LEFT JOIN users rev ON rev.id = b.reviewed_by
`;

export async function findBlogById(id, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `${BLOG_BASE_SELECT} WHERE b.id = ? AND b.deleted_at IS NULL LIMIT 1`,
    [Number(id)]
  );
  if (!rows[0]) return null;

  const tags = await getTagsForBlog(rows[0].id, connection);
  return { ...formatBlogRow(rows[0]), tags };
}

export async function findBlogBySlug(slug, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `${BLOG_BASE_SELECT} WHERE b.slug = ? AND b.deleted_at IS NULL LIMIT 1`,
    [slug.trim().toLowerCase()]
  );
  if (!rows[0]) return null;

  const tags = await getTagsForBlog(rows[0].id, connection);
  return { ...formatBlogRow(rows[0]), tags };
}

export async function findBlogBySlugAnyStatus(slug, excludeId = null, connection = null) {
  const db = connection || getPool();
  let sql = 'SELECT id, slug FROM blogs WHERE slug = ?';
  const params = [slug.trim().toLowerCase()];
  if (excludeId) {
    sql += ' AND id != ?';
    params.push(Number(excludeId));
  }
  sql += ' LIMIT 1';

  const [rows] = await db.query(sql, params);
  return rows[0] || null;
}

export async function listPublicBlogs(params = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(100, Number(params.limit || 12)));
  const offset = (page - 1) * limit;

  let whereClauses = [
    "b.status = 'published'",
    '(b.published_at <= NOW() OR b.published_at IS NULL)',
    'b.deleted_at IS NULL',
  ];
  const queryParams = [];

  if (params.search && params.search.trim()) {
    whereClauses.push('(b.title LIKE ? OR b.excerpt LIKE ? OR MATCH(b.title, b.excerpt, b.content) AGAINST(? IN BOOLEAN MODE))');
    const term = `%${params.search.trim()}%`;
    queryParams.push(term, term, params.search.trim());
  }

  if (params.category && params.category.trim()) {
    whereClauses.push('(bc.slug = ? OR bc.id = ?)');
    queryParams.push(params.category.trim(), Number(params.category) || -1);
  }

  if (params.tag && params.tag.trim()) {
    whereClauses.push('EXISTS (SELECT 1 FROM blog_tag_relations btr JOIN blog_tags bt ON bt.id = btr.tag_id WHERE btr.blog_id = b.id AND (bt.slug = ? OR bt.name = ?))');
    queryParams.push(params.tag.trim().toLowerCase(), params.tag.trim());
  }

  if (params.is_featured !== undefined) {
    whereClauses.push('b.is_featured = ?');
    queryParams.push(params.is_featured ? 1 : 0);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  // Count total
  const countSql = `
    SELECT COUNT(DISTINCT b.id) AS total
    FROM blogs b
    LEFT JOIN blog_categories bc ON bc.id = b.category_id
    ${whereSql}
  `;
  const [countRows] = await db.query(countSql, queryParams);
  const total = Number(countRows[0]?.total || 0);

  // Sorting
  let orderBy = 'b.published_at DESC, b.id DESC';
  if (params.sort === 'popular') {
    orderBy = 'b.view_count DESC, b.published_at DESC';
  } else if (params.sort === 'oldest') {
    orderBy = 'b.published_at ASC, b.id ASC';
  } else if (params.sort === 'title') {
    orderBy = 'b.title ASC';
  }

  const dataSql = `
    ${BLOG_BASE_SELECT}
    ${whereSql}
    ORDER BY ${orderBy}
    LIMIT ? OFFSET ?
  `;
  const [rows] = await db.query(dataSql, [...queryParams, limit, offset]);

  // Batch-fetch tags for all returned blogs
  const blogIds = rows.map(r => r.id);
  let tagsByBlogId = {};
  if (blogIds.length > 0) {
    const [tagRows] = await db.query(
      `SELECT btr.blog_id, bt.id, bt.name, bt.slug
       FROM blog_tags bt
       JOIN blog_tag_relations btr ON btr.tag_id = bt.id
       WHERE btr.blog_id IN (?)
       ORDER BY bt.name ASC`,
      [blogIds]
    );
    tagsByBlogId = tagRows.reduce((acc, tr) => {
      if (!acc[tr.blog_id]) acc[tr.blog_id] = [];
      acc[tr.blog_id].push({ id: tr.id, name: tr.name, slug: tr.slug });
      return acc;
    }, {});
  }

  return {
    items: rows.map(r => ({
      ...formatBlogRow(r),
      tags: tagsByBlogId[r.id] || [],
    })),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function listAdminBlogs(params = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(100, Number(params.limit || 20)));
  const offset = (page - 1) * limit;

  let whereClauses = ['b.deleted_at IS NULL'];
  const queryParams = [];

  if (params.status && params.status !== 'all') {
    whereClauses.push('b.status = ?');
    queryParams.push(params.status);
  }

  if (params.author_id) {
    whereClauses.push('b.author_id = ?');
    queryParams.push(Number(params.author_id));
  }

  if (params.category_id) {
    whereClauses.push('b.category_id = ?');
    queryParams.push(Number(params.category_id));
  }

  if (params.from_date) {
    whereClauses.push('b.created_at >= ?');
    queryParams.push(params.from_date);
  }

  if (params.to_date) {
    whereClauses.push('b.created_at < DATE_ADD(?, INTERVAL 1 DAY)');
    queryParams.push(params.to_date);
  }

  if (params.search && params.search.trim()) {
    whereClauses.push('(b.title LIKE ? OR b.slug LIKE ? OR u.name LIKE ?)');
    const term = `%${params.search.trim()}%`;
    queryParams.push(term, term, term);
  }

  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM blogs b LEFT JOIN users u ON u.id = b.author_id ${whereSql}`,
    queryParams
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `
      ${BLOG_BASE_SELECT}
      ${whereSql}
      ORDER BY b.updated_at DESC
      LIMIT ? OFFSET ?
    `,
    [...queryParams, limit, offset]
  );

  return {
    items: rows.map(formatBlogRow),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function listInstructorBlogs(instructorUserId, params = {}, connection = null) {
  const db = connection || getPool();
  const page = Math.max(1, Number(params.page || 1));
  const limit = Math.max(1, Math.min(100, Number(params.limit || 15)));
  const offset = (page - 1) * limit;

  let whereClauses = ['b.author_id = ?', 'b.deleted_at IS NULL'];
  const queryParams = [Number(instructorUserId)];

  if (params.status && params.status !== 'all') {
    whereClauses.push('b.status = ?');
    queryParams.push(params.status);
  }

  if (params.search && params.search.trim()) {
    whereClauses.push('(b.title LIKE ? OR b.excerpt LIKE ?)');
    const term = `%${params.search.trim()}%`;
    queryParams.push(term, term);
  }

  const whereSql = `WHERE ${whereClauses.join(' AND ')}`;

  const [countRows] = await db.query(
    `SELECT COUNT(*) AS total FROM blogs b ${whereSql}`,
    queryParams
  );
  const total = Number(countRows[0]?.total || 0);

  const [rows] = await db.query(
    `
      ${BLOG_BASE_SELECT}
      ${whereSql}
      ORDER BY b.updated_at DESC
      LIMIT ? OFFSET ?
    `,
    [...queryParams, limit, offset]
  );

  return {
    items: rows.map(formatBlogRow),
    total,
    page,
    limit,
    totalPages: Math.ceil(total / limit) || 1,
  };
}

export async function createBlog(data, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO blogs (
      title, slug, excerpt, content, featured_image, featured_image_alt,
      category_id, author_id, author_type, author_name_snapshot, instructor_id,
      status, is_featured, reading_time_minutes, published_at, scheduled_publish_at,
      reviewed_by, reviewed_at, rejection_reason,
      seo_title, seo_description, seo_keywords, canonical_url, og_image_url
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      data.title,
      data.slug,
      data.excerpt || null,
      data.content,
      data.featured_image || null,
      data.featured_image_alt || null,
      data.category_id || null,
      data.author_id || null,
      data.author_type || 'admin',
      data.author_name_snapshot || null,
      data.instructor_id || null,
      data.status || 'draft',
      data.is_featured ? 1 : 0,
      data.reading_time_minutes || 5,
      data.published_at || null,
      data.scheduled_publish_at || null,
      data.reviewed_by || null,
      data.reviewed_at || null,
      data.rejection_reason || null,
      data.seo_title || null,
      data.seo_description || null,
      data.seo_keywords || null,
      data.canonical_url || null,
      data.og_image_url || null,
    ]
  );

  return result.insertId;
}

export async function updateBlog(id, data, connection = null) {
  const db = connection || getPool();
  const fields = [];
  const params = [];

  const stringFields = [
    'title', 'slug', 'excerpt', 'content', 'featured_image', 'featured_image_alt',
    'author_type', 'author_name_snapshot', 'status', 'rejection_reason',
    'seo_title', 'seo_description', 'seo_keywords', 'canonical_url', 'og_image_url'
  ];

  for (const f of stringFields) {
    if (data[f] !== undefined) {
      fields.push(`\`${f}\` = ?`);
      params.push(data[f] === '' ? null : data[f]);
    }
  }

  if (data.category_id !== undefined) {
    fields.push('`category_id` = ?');
    params.push(data.category_id ? Number(data.category_id) : null);
  }
  if (data.instructor_id !== undefined) {
    fields.push('`instructor_id` = ?');
    params.push(data.instructor_id ? Number(data.instructor_id) : null);
  }
  if (data.is_featured !== undefined) {
    fields.push('`is_featured` = ?');
    params.push(data.is_featured ? 1 : 0);
  }
  if (data.reading_time_minutes !== undefined) {
    fields.push('`reading_time_minutes` = ?');
    params.push(Number(data.reading_time_minutes));
  }
  if (data.published_at !== undefined) {
    fields.push('`published_at` = ?');
    params.push(data.published_at);
  }
  if (data.scheduled_publish_at !== undefined) {
    fields.push('`scheduled_publish_at` = ?');
    params.push(data.scheduled_publish_at);
  }
  if (data.reviewed_by !== undefined) {
    fields.push('`reviewed_by` = ?');
    params.push(data.reviewed_by ? Number(data.reviewed_by) : null);
  }
  if (data.reviewed_at !== undefined) {
    fields.push('`reviewed_at` = ?');
    params.push(data.reviewed_at);
  }

  if (fields.length === 0) return findBlogById(id, connection);

  params.push(Number(id));
  await db.query(`UPDATE blogs SET ${fields.join(', ')} WHERE id = ?`, params);
  return findBlogById(id, connection);
}

export async function softDeleteBlog(id, connection = null) {
  const db = connection || getPool();
  await db.query('UPDATE blogs SET deleted_at = NOW(), status = "archived" WHERE id = ?', [Number(id)]);
  return true;
}

export async function incrementViewCount(id, connection = null) {
  const db = connection || getPool();
  await db.query('UPDATE blogs SET view_count = view_count + 1 WHERE id = ?', [Number(id)]);
}

export async function incrementShareCount(id, connection = null) {
  const db = connection || getPool();
  await db.query('UPDATE blogs SET share_count = share_count + 1 WHERE id = ?', [Number(id)]);
}

export async function findRelatedBlogs(blogId, categoryId, limit = 3, connection = null) {
  const db = connection || getPool();
  let sql = `
    ${BLOG_BASE_SELECT}
    WHERE b.status = 'published' 
      AND (b.published_at <= NOW() OR b.published_at IS NULL)
      AND b.deleted_at IS NULL
      AND b.id != ?
  `;
  const params = [Number(blogId)];

  if (categoryId) {
    sql += ' AND b.category_id = ?';
    params.push(Number(categoryId));
  }

  sql += ' ORDER BY b.published_at DESC LIMIT ?';
  params.push(Number(limit));

  const [rows] = await db.query(sql, params);
  const blogIds = rows.map(r => r.id);
  let tagsByBlogId = {};
  if (blogIds.length > 0) {
    const [tagRows] = await db.query(
      `SELECT btr.blog_id, bt.id, bt.name, bt.slug
       FROM blog_tags bt
       JOIN blog_tag_relations btr ON btr.tag_id = bt.id
       WHERE btr.blog_id IN (?)
       ORDER BY bt.name ASC`,
      [blogIds]
    );
    tagsByBlogId = tagRows.reduce((acc, tr) => {
      if (!acc[tr.blog_id]) acc[tr.blog_id] = [];
      acc[tr.blog_id].push({ id: tr.id, name: tr.name, slug: tr.slug });
      return acc;
    }, {});
  }

  return rows.map(r => ({
    ...formatBlogRow(r),
    tags: tagsByBlogId[r.id] || [],
  }));
}

export async function findEligibleScheduledBlogs(connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(`
    SELECT id, title, slug, scheduled_publish_at, author_id
    FROM blogs
    WHERE status = 'scheduled'
      AND scheduled_publish_at <= NOW()
      AND deleted_at IS NULL
    FOR UPDATE
  `);
  return rows;
}

/**
 * ---------------------------------------------------------------------------
 * 4. Blog Review History Repository Methods
 * ---------------------------------------------------------------------------
 */

export async function createReviewHistory(entry, connection = null) {
  const db = connection || getPool();
  const [result] = await db.query(
    `INSERT INTO blog_review_history (
      blog_id, actor_id, action, previous_status, new_status, notes
    ) VALUES (?, ?, ?, ?, ?, ?)`,
    [
      Number(entry.blog_id),
      entry.actor_id ? Number(entry.actor_id) : null,
      entry.action,
      entry.previous_status,
      entry.new_status,
      entry.notes || null,
    ]
  );
  return result.insertId;
}

export async function getReviewHistoryForBlog(blogId, connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT 
      brh.*,
      u.name AS actor_name,
      u.email AS actor_email,
      u.role AS actor_role
     FROM blog_review_history brh
     LEFT JOIN users u ON u.id = brh.actor_id
     WHERE brh.blog_id = ?
     ORDER BY brh.created_at DESC`,
    [Number(blogId)]
  );
  return rows;
}

export async function listAdminBlogAuthors(connection = null) {
  const db = connection || getPool();
  const [rows] = await db.query(
    `SELECT DISTINCT u.id, u.name, u.email, u.avatar_url AS avatar
     FROM users u
     INNER JOIN blogs b ON b.author_id = u.id
     WHERE b.deleted_at IS NULL
       AND u.deleted_at IS NULL
     ORDER BY u.name ASC`
  );
  return rows.map(r => ({
    id: Number(r.id),
    name: r.name,
    email: r.email,
    avatar: r.avatar,
  }));
}

/**
 * Safely converts a database date/timestamp value to ISO string, returning null on invalid/zero dates.
 */
function toIsoOrNull(value) {
  if (!value) return null;
  const parsed = value instanceof Date ? value : new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * ---------------------------------------------------------------------------
 * Row Formatter Helper
 * ---------------------------------------------------------------------------
 */
function formatBlogRow(row) {
  if (!row) return null;
  return {
    id: Number(row.id),
    title: row.title,
    slug: row.slug,
    excerpt: row.excerpt,
    content: row.content,
    featured_image: row.featured_image,
    featured_image_alt: row.featured_image_alt,
    category: row.category_id ? {
      id: Number(row.category_id),
      name: row.category_name,
      slug: row.category_slug,
    } : null,
    author: {
      id: row.author_id ? Number(row.author_id) : null,
      name: row.author_name || row.author_name_snapshot || 'Editorial Team',
      email: row.author_email,
      avatar: row.author_avatar,
      type: row.author_type,
    },
    instructor: (row.instructor_id || row.instructor_name) ? {
      id: row.instructor_id ? Number(row.instructor_id) : null,
      name: row.instructor_name,
      designation: row.instructor_designation,
      photo: row.instructor_photo,
    } : null,
    status: row.status,
    is_featured: Boolean(row.is_featured),
    reading_time_minutes: Number(row.reading_time_minutes || 5),
    view_count: Number(row.view_count || 0),
    share_count: Number(row.share_count || 0),
    published_at: toIsoOrNull(row.published_at),
    scheduled_publish_at: toIsoOrNull(row.scheduled_publish_at),
    reviewed_by: row.reviewed_by ? {
      id: Number(row.reviewed_by),
      name: row.reviewer_name,
    } : null,
    reviewed_at: toIsoOrNull(row.reviewed_at),
    rejection_reason: row.rejection_reason,
    seo: {
      title: row.seo_title || row.title,
      description: row.seo_description || row.excerpt,
      keywords: row.seo_keywords,
      canonical_url: row.canonical_url,
      og_image_url: row.og_image_url || row.featured_image,
    },
    created_at: toIsoOrNull(row.created_at) ?? String(row.created_at),
    updated_at: toIsoOrNull(row.updated_at) ?? String(row.updated_at),
  };
}
