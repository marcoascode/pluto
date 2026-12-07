<?php
/**
 * Plugin Name:       Sepe noindex/canonical pages
 * Description:       Marca as variantes das LPs em teste do Pluto (páginas "v2-slug", "v3-slug"…) com noindex e canonical para a LP original, com ou sem Yoast/Rank Math, e tira essas páginas dos sitemaps.
 * Version:           1.0.0
 * Requires at least: 5.7
 * Requires PHP:      7.4
 * Author:            Sepe
 * License:           GPL-2.0-or-later
 * Text Domain:       sepe-noindex-canonical
 *
 * Como uma página vira variante (qualquer uma das duas):
 *  1. o Pluto grava pela REST API os campos sepe_noindex (true) e sepe_canonical (URL da LP original);
 *  2. sem os campos, o slug segue o padrão do Pluto, "v{n}-{slug da LP}" com n ≥ 2, e a LP original existe no site.
 * A LP original (sem prefixo) nunca é marcada. O canonical só aceita URL do próprio site.
 *
 * O que faz na variante:
 *  - <meta name="robots" content="noindex, follow"> (WordPress, Yoast ou Rank Math, o que estiver ativo) e o cabeçalho
 *    X-Robots-Tag: noindex, follow;
 *  - <link rel="canonical"> para a LP original (WordPress, Yoast ou Rank Math);
 *  - fora dos sitemaps do WordPress, do Yoast e do Rank Math.
 * A rota GET /wp-json/sepe/v1/status informa ao Pluto que o plugin está ativo.
 */

if (!defined('ABSPATH')) {
	exit;
}

const SEPE_NC_VERSION = '1.0.0';

/* ───────────── campos gravados pelo Pluto pela REST API ───────────── */

add_action('init', function () {
	$auth = function ($allowed, $meta_key, $post_id) {
		return current_user_can('edit_post', $post_id);
	};
	register_post_meta('page', 'sepe_noindex', [
		'type'          => 'boolean',
		'single'        => true,
		'default'       => false,
		'show_in_rest'  => true,
		'auth_callback' => $auth,
	]);
	register_post_meta('page', 'sepe_canonical', [
		'type'              => 'string',
		'single'            => true,
		'default'           => '',
		'show_in_rest'      => true,
		'sanitize_callback' => 'sepe_nc_sanitize_url',
		'auth_callback'     => $auth,
	]);
});

add_action('rest_api_init', function () {
	register_rest_route('sepe/v1', '/status', [
		'methods'             => 'GET',
		'permission_callback' => '__return_true',
		'callback'            => function () {
			return ['plugin' => 'sepe-noindex-canonical', 'version' => SEPE_NC_VERSION];
		},
	]);
});

/** Só URL http(s) do próprio site; qualquer outra coisa vira vazio. */
function sepe_nc_sanitize_url($value) {
	$url = esc_url_raw(trim((string) $value), ['http', 'https']);
	if ($url === '') {
		return '';
	}
	$host = strtolower((string) wp_parse_url($url, PHP_URL_HOST));
	$home = strtolower((string) wp_parse_url(home_url('/'), PHP_URL_HOST));
	$bare = function ($h) {
		return preg_replace('/^www\./', '', $h);
	};
	return $host !== '' && $bare($host) === $bare($home) ? $url : '';
}

/* ───────────── a página atual é variante? ───────────── */

/**
 * Canonical da variante exibida agora, ou null quando a página não é variante.
 * Resultado guardado por requisição.
 */
function sepe_nc_variant_canonical() {
	static $done = false, $result = null;
	if ($done) {
		return $result;
	}
	if (!did_action('wp')) {
		return null;   // ainda sem a consulta principal: não guarda o resultado
	}
	$done = true;
	if (!is_page()) {
		return null;
	}
	$post = get_queried_object();
	if (!($post instanceof WP_Post)) {
		return null;
	}

	// 1 · campos gravados pelo Pluto
	if (get_post_meta($post->ID, 'sepe_noindex', true)) {
		$canonical = sepe_nc_sanitize_url(get_post_meta($post->ID, 'sepe_canonical', true));
		if ($canonical === '') {
			$canonical = sepe_nc_original_by_slug($post) ?: '';
		}
		$result = $canonical;   // '' = noindex sem canonical conhecido
		return $result;
	}

	// 2 · padrão de slug do Pluto, só com a LP original existente
	$original = sepe_nc_original_by_slug($post);
	if ($original) {
		$result = $original;
	}
	return $result;
}

/** URL da LP original para um slug "v{n}-{slug}" (n ≥ 2), ou null. */
function sepe_nc_original_by_slug(WP_Post $post) {
	if (!preg_match('/^v([2-9]|[1-9]\d+)-(.+)$/', $post->post_name, $m)) {
		return null;
	}
	$slug = $m[2];
	$args = [
		'post_type'      => 'page',
		'post_status'    => 'publish',
		'posts_per_page' => 1,
		'no_found_rows'  => true,
		'fields'         => 'ids',
		'post__not_in'   => [$post->ID],
	];
	$ids = get_posts($args + ['name' => $slug]);
	if (!$ids && strlen($post->post_name) >= 90) {
		// o Pluto corta o slug da variante em 90 caracteres: procura a LP cujo slug começa pelo trecho
		global $wpdb;
		$id = $wpdb->get_var($wpdb->prepare(
			"SELECT ID FROM {$wpdb->posts} WHERE post_type = 'page' AND post_status = 'publish' AND ID <> %d AND post_name LIKE %s ORDER BY ID LIMIT 1",
			$post->ID,
			$wpdb->esc_like($slug) . '%'
		));
		$ids = $id ? [(int) $id] : [];
	}
	return $ids ? get_permalink($ids[0]) : null;
}

function sepe_nc_is_variant() {
	return sepe_nc_variant_canonical() !== null;
}

/* ───────────── robots ───────────── */

// WordPress 5.7+ (sem plugin de SEO)
add_filter('wp_robots', function ($robots) {
	if (!sepe_nc_is_variant()) {
		return $robots;
	}
	unset($robots['index'], $robots['nofollow']);
	$robots['noindex'] = true;
	$robots['follow']  = true;
	return $robots;
}, 99);

// Yoast
add_filter('wpseo_robots', function ($robots) {
	return sepe_nc_is_variant() ? 'noindex, follow' : $robots;
}, 99);
add_filter('wpseo_robots_array', function ($robots) {
	if (!sepe_nc_is_variant() || !is_array($robots)) {
		return $robots;
	}
	$robots['index']  = 'noindex';
	$robots['follow'] = 'follow';
	return $robots;
}, 99);

// Rank Math
add_filter('rank_math/frontend/robots', function ($robots) {
	if (!sepe_nc_is_variant() || !is_array($robots)) {
		return $robots;
	}
	$robots['index']  = 'noindex';
	$robots['follow'] = 'follow';
	return $robots;
}, 99);

// cabeçalho HTTP (vale mesmo com cache de página que preserve cabeçalhos)
add_action('template_redirect', function () {
	if (sepe_nc_is_variant() && !headers_sent()) {
		header('X-Robots-Tag: noindex, follow', true);
	}
}, 1);

/* ───────────── canonical ───────────── */

$sepe_nc_canonical = function ($url) {
	$canonical = sepe_nc_variant_canonical();
	return $canonical ? $canonical : $url;
};
add_filter('get_canonical_url', $sepe_nc_canonical, 99);   // WordPress (rel_canonical)
add_filter('wpseo_canonical', $sepe_nc_canonical, 99);     // Yoast
add_filter('rank_math/frontend/canonical', $sepe_nc_canonical, 99);   // Rank Math

/* ───────────── sitemaps ───────────── */

/** IDs das páginas marcadas pelo Pluto (as do padrão de slug sem os campos continuam no sitemap). */
function sepe_nc_marked_ids() {
	static $ids = null;
	if ($ids === null) {
		$ids = array_map('intval', get_posts([
			'post_type'      => 'page',
			'post_status'    => 'any',
			'posts_per_page' => -1,
			'no_found_rows'  => true,
			'fields'         => 'ids',
			'meta_key'       => 'sepe_noindex',
			'meta_value'     => '1',
		]));
	}
	return $ids;
}

// WordPress
add_filter('wp_sitemaps_posts_query_args', function ($args, $post_type) {
	if ($post_type === 'page' && sepe_nc_marked_ids()) {
		$args['post__not_in'] = array_merge($args['post__not_in'] ?? [], sepe_nc_marked_ids());
	}
	return $args;
}, 10, 2);

// Yoast
add_filter('wpseo_exclude_from_sitemap_by_post_ids', function ($ids) {
	return array_merge((array) $ids, sepe_nc_marked_ids());
});

// Rank Math
add_filter('rank_math/sitemap/entry', function ($url, $type, $object) {
	if ($type === 'post' && $object instanceof WP_Post && in_array((int) $object->ID, sepe_nc_marked_ids(), true)) {
		return false;
	}
	return $url;
}, 10, 3);
