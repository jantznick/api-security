# OpenResty with the API Glimpse Lua sampler and lua-resty-http
FROM openresty/openresty:1.25.3.2-0-alpine-fat AS lua
RUN opm get ledgetech/lua-resty-http

FROM openresty/openresty:1.25.3.2-0-alpine
COPY --from=lua /usr/local/openresty/site /usr/local/openresty/site
COPY connectors/nginx/apiglimpse.lua connectors/nginx/redaction.lua connectors/nginx/redaction_words.lua /etc/nginx/lua/
COPY demo/nginx-openresty/openresty/nginx.conf /usr/local/openresty/nginx/conf/nginx.conf
# nginx writes its pid and temp files here
RUN chown -R nobody /usr/local/openresty/nginx
USER nobody
EXPOSE 80
